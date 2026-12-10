#!/usr/bin/env bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
: "${ANDROID_HOME:?Android SDK is required}"
SDK_PLATFORM=${SDK_PLATFORM:-android-35}
BUILD_TOOLS=${BUILD_TOOLS:-35.0.0}
JAR="$ANDROID_HOME/platforms/$SDK_PLATFORM/android.jar"
D8="$ANDROID_HOME/build-tools/$BUILD_TOOLS/d8"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cp -a clawd_pet "$WORK/pkg"
mkdir -p "$WORK/classes" "$WORK/dex" "$WORK/pkg/resources/native" "$WORK/pkg/licenses" dist
javac -source 8 -target 8 -Xlint:-options -encoding UTF-8 -classpath "$JAR" -d "$WORK/classes" clawd_pet/native-src/clawd_pet/*.java
mapfile -d '' CLASSES < <(find "$WORK/classes" -name '*.class' -print0)
"$D8" --min-api 26 --lib "$JAR" --output "$WORK/dex" "${CLASSES[@]}"
cp "$WORK/dex/classes.dex" "$WORK/pkg/resources/native/clawd_host.dex"
python3 tools/bundle-whale.py "$WORK/pkg"
cp LICENSE "$WORK/pkg/licenses/AGPL-3.0.txt"
rm -rf "$WORK/pkg/native-src"
python3 - "$WORK/pkg" "$ROOT/dist/clawd_pet.toolpkg" <<'PY'
import json,re,sys,zipfile
from pathlib import Path
p,o=map(Path,sys.argv[1:]);m=json.loads((p/'manifest.json').read_text())
main=p/'main.js'
source=main.read_text(encoding='utf-8')
source,count=re.subn(r'^const PACKAGE_VERSION = [^;\n]+;',lambda _: 'const PACKAGE_VERSION = '+json.dumps(m['version'])+';',source,flags=re.M)
if count!=1: raise SystemExit('Expected one PACKAGE_VERSION declaration')
main.write_text(source,encoding='utf-8')
for r in m['resources']:
    if not (p/r['path']).is_file(): raise SystemExit('Missing resource '+r['path'])
with zipfile.ZipFile(o,'w',zipfile.ZIP_DEFLATED) as z:
    for f in sorted(p.rglob('*')):
        if f.is_file(): z.write(f,f.relative_to(p).as_posix())
print(o)
PY
