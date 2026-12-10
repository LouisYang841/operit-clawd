#!/usr/bin/env python3
"""Embed a data-only default pet. Local default-pet/ overrides the pinned whale."""
import base64, json, shutil, sys
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
local = root / 'default-pet'
upstream = root / 'third_party/dsh-attention/assets/pet'
source = local if local.is_dir() else upstream
pkg = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root / 'clawd_pet'
if source == local:
    attribution = json.loads((source/'attribution.json').read_text(encoding='utf-8'))
else:
    attribution = dict(author='上善无形; ZipZipPipe; QYQCAMIAO; knight-dotcom9',
        license='CC BY-NC-SA 4.0',
        source='https://github.com/AnLifeX/dsh-attention/tree/79af6b3036af95dc3499217a046c4503f7e3d505/assets/pet')
for key in ('author','license','source'):
    if not isinstance(attribution.get(key),str) or not attribution[key].strip():
        raise SystemExit('Missing attribution: '+key)
# 发言设定（戳台词 / 对话标题 / 自称 / 标记 emoji）：source 目录里的 speech.json 优先，
# 否则用仓库根的 default-pet-speech.json；都没有就让运行时的 fallback 生效。
speech_file = source/'speech.json'
if not speech_file.is_file():
    speech_file = root/'default-pet-speech.json'
speech = None
if speech_file.is_file():
    raw = json.loads(speech_file.read_text(encoding='utf-8'))
    # 以 _ 开头的键只用于文件里的注释，不进包
    speech = {k: v for k, v in raw.items() if not k.startswith('_')} or None
for name in ('LICENSE.txt','NOTICE.md'):
    if not (source/name).is_file():
        raise SystemExit('Missing artwork notice: '+name)
names = [name for name in ('pack.json','pet.json') if (source/name).is_file()]
if len(names) != 1:
    raise SystemExit('Expected exactly one pack.json or pet.json')
name = names[0]
manifest = json.loads((source/name).read_text(encoding='utf-8'))
manifest.update({key:attribution[key] for key in ('author','license','source')})
if speech: manifest['speech'] = speech
fmt = 'dsh' if name == 'pack.json' else 'codex'
if fmt == 'dsh':
    if manifest.get('schema') != 1:
        raise SystemExit('DSH schema 1 required')
    refs = sorted({a['sheet'] for a in manifest['animations'].values()})
else:
    version = manifest.get('spriteVersionNumber',1)
    if version not in (1,2):
        raise SystemExit('Expected Codex V1 or V2')
    refs = [manifest.get('spritesheetPath','spritesheet.webp')]
if not refs or len(refs)>64:
    raise SystemExit('Invalid image count')
images, data, decoded, total = {}, {}, 0, 0
for i,ref in enumerate(refs,1):
    if not isinstance(ref,str) or not ref or ref.startswith('.') or any(c in ref for c in ('/','\\',':','\x00')):
        raise SystemExit('Image references must be flat file names')
    path=source/ref
    ext=path.suffix.lower()
    if ext not in ('.png','.webp') or (fmt=='dsh' and ext!='.png'):
        raise SystemExit('Unsupported image type: '+ref)
    raw=path.read_bytes()
    total+=len(raw)
    if len(raw)>16*1024*1024 or total>64*1024*1024:
        raise SystemExit('Image size budget exceeded')
    with Image.open(path) as im:
        if im.format != {'.png':'PNG','.webp':'WEBP'}[ext] or getattr(im,'is_animated',False):
            raise SystemExit('Unsupported image encoding: '+ref)
        w,h=im.size
        decoded+=w*h*4
        if not (1<=w<=4096 and 1<=h<=4096 and w*h<=4194304 and decoded<=96*1024*1024):
            raise SystemExit('Image dimensions or memory budget exceeded')
    if fmt=='codex':
        frame=manifest.get('frame',{})
        if version==2 and ('frame' in manifest or 'animations' in manifest):
            raise SystemExit('Codex V2 uses the standard grid')
        fw,fh=frame.get('width',192),frame.get('height',208)
        cols,rows=frame.get('columns',8),frame.get('rows',11 if version==2 else 9)
        if (w,h)!=(fw*cols,fh*rows):
            raise SystemExit(f'Atlas dimensions {w}x{h} do not match {cols}x{rows} grid of {fw}x{fh}')
    file=f'img-{i}{ext}'
    images[ref]=dict(file=file,w=w,h=h)
    data[file]='data:image/'+ext[1:]+';base64,'+base64.b64encode(raw).decode('ascii')
info=dict(format=fmt,manifest=manifest,images=images)
main=pkg/'main.js'
s=main.read_text(encoding='utf-8')
def js(value):
    return json.dumps(value,ensure_ascii=True,separators=(',',':'))
for before,after in [
    ('const BUILTIN_WHALE = null; // __BUILTIN_WHALE__','const BUILTIN_WHALE = '+js(info)+';'),
    ("const BUILTIN_WHALE_ATLAS = ''; // __BUILTIN_WHALE_ATLAS__",'const BUILTIN_WHALE_ATLAS = '+js(data)+';')]:
    if s.count(before)!=1:
        raise SystemExit('Missing or duplicate build marker: '+before)
    s=s.replace(before,after,1)
main.write_text(s,encoding='utf-8')
notice=pkg/'licenses/default-pet'
notice.mkdir(parents=True,exist_ok=True)
for filename in ('LICENSE.txt','NOTICE.md',name):
    shutil.copyfile(source/filename,notice/filename)
(notice/'attribution.json').write_text(json.dumps(attribution,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
(notice/'INTEGRATION.txt').write_text('Artwork embedded unchanged as base64; timing and state mappings adapted in plugin code. Artwork license: '+attribution['license']+'\nUpstream: '+attribution['source']+'\n',encoding='utf-8')
