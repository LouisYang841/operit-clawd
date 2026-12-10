#!/usr/bin/env python3
"""把 clawd_pet/sprites/ 里的序列帧内联进 clawd_pet/main.js（base64 data URI）。

为什么需要：`buildSpr()` 通过 `Tools.Files.list()` 判断素材是否可读，而 `pet.html`
只能加载 `sprites/<name>.png` 这样的相对路径。当沙盒的文件执行器不可用
（例：Shizuku 未运行）时，list 抛异常被吞 → `SPR` 为空 → 画布永远拿不到 `.on`，
悬浮窗在屏上却完全空白，而 `clawd_status` 仍然显示一切正常。

内联之后素材不再依赖文件系统。降级式改动：目录能列出时仍然走原来的相对路径，
用户自己放进 `CFG_DIR/sprites` 的素材照旧优先；只有列表失败时才用内联数据。

用法:
    python3 tools/inline-sprites.py            # 重新生成 base64 并打补丁
    python3 tools/inline-sprites.py --check    # 只校验 main.js 是否与 sprites/ 同步
"""
import base64
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PKG = os.path.join(ROOT, 'clawd_pet')
MAIN_JS = os.path.join(PKG, 'main.js')
SPR_DIR = os.path.join(PKG, 'sprites')

DECL = 'const SPR_DATA = '
CFG_DECL = 'const SPR_CFG = '
FN_ANCHOR = 'async function buildSpr()'



def sprite_data():
    data = {}
    for fn in sorted(os.listdir(SPR_DIR)):
        if fn.endswith('.png'):
            with open(os.path.join(SPR_DIR, fn), 'rb') as f:
                raw = f.read()
            data[fn[:-4]] = 'data:image/png;base64,' + base64.b64encode(raw).decode()
    return data


def strip_decl(src, decl):
    """去掉已有的 SPR_DATA 声明，便于重新生成。"""
    i = src.find(decl)
    if i < 0:
        return src
    j = src.find('\n', i)
    return src[:i] + src[j + 1:]


def build(src, data, cfg):
    body = strip_decl(strip_decl(src, DECL), CFG_DECL)

    if FN_ANCHOR not in body:
        raise SystemExit('ERROR: anchor "%s" not found' % FN_ANCHOR)

    if "fsOk = false; names = {};" not in body or "(!fsOk && SPR_DATA[f])" not in body:
        raise SystemExit('ERROR: expected inline fallback runtime not found')

    return body.replace(
        FN_ANCHOR,
        '%s%s;\n%s%s;\n%s' % (DECL, json.dumps(data, sort_keys=True, separators=(',', ':')), CFG_DECL, json.dumps(cfg, ensure_ascii=False, separators=(',', ':')), FN_ANCHOR),
        1,
    )


def extract(src):
    """取出 main.js 里已内联的 SPR_DATA / SPR_CFG（用于语义比较）。"""
    got = {}
    for line in src.split('\n'):
        for decl, key in ((DECL, 'spr'), (CFG_DECL, 'cfg')):
            if line.startswith(decl):
                if key in got:
                    raise SystemExit('ERROR: duplicated %s declaration' % key)
                got[key] = json.loads(line[len(decl):].strip().rstrip(';'))
    return got


def main():
    check = '--check' in sys.argv[1:]

    with open(MAIN_JS, encoding='utf-8') as f:
        src = f.read()
    with open(os.path.join(SPR_DIR, 'sprites.json'), encoding='utf-8') as f:
        cfg = json.load(f)

    data = sprite_data()

    if check:
        # 语义比较：2 与 2.0 这类序列化差异不算不同步
        got = extract(src)
        problems = []
        if got.get('spr') != data:
            problems.append('SPR_DATA 与 sprites/*.png 不一致')
        if got.get('cfg') != cfg:
            problems.append('SPR_CFG 与 sprites/sprites.json 不一致')
        if problems:
            print('main.js 与 sprites/ 不同步：%s\n请运行: python3 tools/inline-sprites.py' % '；'.join(problems))
            return 1
        print('ok: %d sprites inlined, in sync' % len(data))
        return 0

    patched = build(src, data, cfg)
    if patched == src:
        print('already up to date (%d sprites)' % len(data))
        return 0

    with open(MAIN_JS, 'w', encoding='utf-8') as f:
        f.write(patched)
    print('inlined %d sprites -> clawd_pet/main.js (%d bytes)'
          % (len(data), len(patched.encode('utf-8'))))
    return 0


if __name__ == '__main__':
    sys.exit(main())
