#!/bin/sh
# Android 朋友用的網頁版（jiujiuandroid.sanbaofang.com）：Cloudflare Pages 專案的建置命令跑這支，輸出資料夾填 site-android。
# 只放遊戲本體（index.html、manifest.json、assets/），不進搜尋引擎（網址只私下給 Android 的朋友）。
# 遊戲在這個網址會自己認出來（index.html 的 DROID_WEB），不跳「App 上架了」提醒卡。
set -e
cd "$(dirname "$0")/.."
OUT=site-android
mkdir -p "$OUT"
cp index.html manifest.json "$OUT"/
cp -R assets "$OUT"/
printf '/*\n  X-Robots-Tag: noindex, nofollow\n' > "$OUT"/_headers
printf 'User-agent: *\nDisallow: /\n' > "$OUT"/robots.txt
echo "built $OUT"
