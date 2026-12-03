#!/usr/bin/env python3
"""商店截圖說明文字用的字型子集（store/fonts/），只收 store/listing.json 各語言 shots 用到的字。
跟遊戲的 assets/fonts/ 分開：說明文字不進遊戲，遊戲的字型不用變大。
用法：python3 tools/make-caption-fonts.py <來源目錄>（同 make-fonts.py：ChironGoRoundTC[wght].ttf、ZenMaruGothic-Bold/Black.ttf）
改了 listing.json 的 shots 要重跑，不然新字會用系統字型。"""
import json, os, sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset
src = sys.argv[1]; root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, 'store', 'fonts'); os.makedirs(out, exist_ok=True)
L = json.load(open(os.path.join(root, 'store', 'listing.json'), encoding='utf-8'))
def chars(langs): return ''.join(sorted({c for l in langs for v in list(L[l].get('shots', {}).values()) + L[l].get('preview', []) for s in v for c in s})) + ' 0123456789'   # 截圖說明＋預覽影片字幕
def sub(font, dst, text):
    o = subset.Options(); o.flavor = 'woff2'; o.layout_features = ['*']; o.notdef_outline = True; o.hinting = False
    ss = subset.Subsetter(o); ss.populate(text=text); ss.subset(font); font.flavor = 'woff2'; font.save(dst); print(dst, os.path.getsize(dst))
other = chars([l for l in L if l != 'ja'])
for w in (700, 900):
    sub(instancer.instantiateVariableFont(TTFont(os.path.join(src, 'ChironGoRoundTC[wght].ttf')), {'wght': w}, inplace=False), os.path.join(out, f'cap-chiron-{w}.woff2'), other)
for w, n in ((700, 'Bold'), (900, 'Black')):
    sub(TTFont(os.path.join(src, f'ZenMaruGothic-{n}.ttf')), os.path.join(out, f'cap-zenmaru-{w}.woff2'), chars(['ja']))
