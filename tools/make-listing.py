#!/usr/bin/env python3
"""讀 store/listing.json（商店文案的唯一來源），檢查各商店的字數上限，輸出 docs/store-listing.md。
用法：python3 tools/make-listing.py（超過上限會報錯並結束）。改文案只改 listing.json，不要直接改產出的 md。"""
import json, os, sys
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
L = json.load(open(os.path.join(root, 'store', 'listing.json'), encoding='utf-8'))
LIM = {'name': 30, 'subtitle': 30, 'promo': 170, 'short': 80, 'keywords': 100, 'whatsNew': 4000, 'description': 4000}
NAMES = {'zh-Hant': '繁體中文（zh-Hant／台灣）', 'en': 'English（en-US）', 'en-GB': 'English（en-GB／英國，只有商店頁，遊戲用 en）', 'ja': '日本語（ja）', 'ko': '한국어（ko）', 'es': 'Español（es-MX／中南美，App Store 選「Spanish (Mexico)」）'}
def desc(d, store):   # description 裡的 {store} 換成該商店的名字
    return d['description'].replace('{store}', d['stores'][store])
bad = []
for lang, d in L.items():
    for k, m in LIM.items():
        if k == 'description': continue
        if len(d[k]) > m: bad.append(f'{lang}.{k}: {len(d[k])} > {m}')
    for st in ('apple', 'google'):
        t = desc(d, st)
        if len(t) > LIM['description']: bad.append(f'{lang}.description({st}): {len(t)} > {LIM["description"]}')
        if '{' in t: bad.append(f'{lang}.description({st}): 還有沒換掉的 {{…}}')
    if 'Google Play' in desc(d, 'apple'): bad.append(f'{lang}.description(apple): 不能出現 Google Play（Apple 2.3.10）')
if bad: sys.exit('超過字數上限：\n' + '\n'.join(bad))

o = []
w = o.append
w('''# 商店文案與截圖

> 本檔由 `tools/make-listing.py` 從 `store/listing.json` 產生，**要改文案請改 JSON 再重跑**。英文、日文是 Claude 寫的，**上架前請母語者看過**。
> 字數都是「字元數」；Apple 與 Google 的上限（名稱 30、副標 30、Apple 宣傳文字 170、Google 簡短說明 80、關鍵字 100、完整說明 4000）已用腳本檢查過。上限以後台當下顯示為準。

## 一、各語言文案

完整說明分 **Apple 版**與 **Google 版**，只差付款那句的商店名稱：Apple 2.3.10 規定 App 與商店資料不能出現別的平台或商店的名字，所以 Apple 版只寫 App Store。Apple 的「名稱」與 Google 的「應用程式名稱」相同。
''')
for lang, d in L.items():
    w(f'### {NAMES[lang]}\n')
    w('| 欄位 | 字數／上限 | 內容 |\n|---|---|---|')
    rows = [('名稱（Apple Name／Google 標題）', 'name'), ('副標題（Apple Subtitle）', 'subtitle'), ('宣傳文字（Apple Promotional Text）', 'promo'),
            ('簡短說明（Google Short description）', 'short'), ('關鍵字（Apple Keywords）', 'keywords'), ('新功能（What\'s New）', 'whatsNew')]
    for label, k in rows:
        w(f'| {label} | {len(d[k])}／{LIM[k]} | {d[k]} |')
    for st, label in (('apple', 'Apple 版（App Store Connect）'), ('google', 'Google 版（Play Console）')):
        t = desc(d, st)
        w(f'\n**完整說明：{label}**（{len(t)}／{LIM["description"]}）\n')
        w('```text\n' + t + '\n```\n')
w('''> 關鍵字不要重複名稱與副標題裡已有的字（Apple 會自己索引）；不要放競品或商標名稱。
> 說明中沒有宣稱成效（如「保證進步」），也沒有宣稱「手繪」（寵物與配件插畫是 AI 生成，見 `CLAUDE.md`）。

## 二、類別與分級（建議）

| 項目 | 建議 |
|---|---|
| Apple 主要類別／次要類別 | 教育（Education）／遊戲（Games），子類別選「家庭遊戲」（Family；「教育」子類別已經沒有了），第二個子類別可選「動作遊戲」或留空 |
| Apple Kids 類別 | 勾選，年齡層**只能選一個**：建議 **6–8**（主要對象是小二、小三）。**核准後不能改、也不能退出 Kids**，之後每一版都要守 Kids 規則（不能加第三方分析、廣告，外部連結與購買要家長關卡）。來源：developer.apple.com/app-store/categories/、App Store Connect 說明「Set an app age rating」 |
| Apple 年齡分級問卷 | 照實填，全部答「無／沒有」：暴力（卡通或幻想暴力也答無）、**Contests（競賽）答無**（沒有線上排行、不跟別的玩家比；答 Frequent 會變 13+、進不了 Kids）、**Loot Boxes 答無**（定義是「可購買的隨機虛擬物品」，遊戲的寶箱不能買）、使用者產生內容、社群媒體、In-App Controls、Shared Location、Dating、不受限網頁存取、賭博 → 預期 4+。問卷**沒有**「App 內購買」這一題。來源：App Store Connect 說明「Age ratings values and definitions」 |
| Google 類別 | 教育（Education）；Families：目標年齡 6–8、9–12 |
| Google 內容分級（IARC） | 「數位購買」答「是」（有 `unlock_all` 內購），其他全部「否」；預期全年齡 |
| 價格 | App 本身**免費**＋一個**非消耗型**內購 `unlock_all`（建議 US$2.99，解鎖記憶翻牌（1.6 前是幽靈競速）、雙人拔河、哪個大、炸彈拆除）；無廣告（Play Console「包含廣告」選「否」）。Apple 要在商品設定打開「家人共享」 |
| 版權欄（Apple Copyright） | `2026 三寶飯`（不要自己打 ©，Apple 會自動加） |

## 三、隱私問卷（照實填）

| 商店欄位 | 填法 | 依據 |
|---|---|---|
| Apple App Privacy | **Data Not Collected**（不收集資料）；不追蹤 | 遊戲本身沒有網路請求；購買走 StoreKit，Apple 的說明頁寫「You are not responsible for disclosing data collected by Apple」，付款資料在 app 外輸入、開發者拿不到也不算收集；`PrivacyInfo.xcprivacy` 一致 |
| Apple Privacy Policy URL | `https://jiujiu.sanbaofang.com/privacy/`（各語言版可填 `…/privacy/en.html`、`…/privacy/ja.html`） | merge 後要先在瀏覽器確認打得開 |
| Apple Support URL | `https://jiujiu.sanbaofang.com/support/`（三語支援頁，內含聯絡 email 與常見問題；在 #48 的分支） | merge 後先在瀏覽器確認打得開 |
| 聯絡 email（Apple／Google 開發者資料） | `gigigagagogogege@gmail.com` | 會公開顯示 |
| Google Data safety | 預計填「此應用程式不會收集或分享任何使用者資料」，**但上架前要在 Play Console 的說明再確認一次**：Google 付款程式庫（billing 9.1.0）會帶進 Google 自己的記錄元件（`datatransport`，也是 `INTERNET`／`ACCESS_NETWORK_STATE` 權限的來源），Google 的說明把付款程式庫列為「財務資訊」的例子，但沒有講清楚只用它解鎖、不存購買紀錄的 app 要不要申報；查不到官方答案就問 Play 支援 | 遊戲程式本身不連網；我們沒有伺服器、收不到購買紀錄 |
| Google 廣告 ID 宣告 | 不使用 | — |
| 「備份紀錄」功能 | 不改變上面的答案：備份檔／備份碼由大人自己存放，遊戲不上傳、我們收不到，所以仍是「不收集」 | 隱私權政策已寫明 |
| Google「目標對象與內容」 | 勾選兒童年齡層；回答「含有廣告：否」 | — |
| App Review Notes（給 Apple） | 見下 | — |

**App Review Notes 建議內容（英文）**：

```text
9×9 Meteor Squad is an offline times-tables practice game for children. It has no accounts, no ads, no analytics or advertising SDKs, and the game itself makes no network requests. All progress is stored on the device only.
In-app purchase: Meteor Defense, the Star Map, the pet and daily missions are free. The other four games (Memory Match, Tug of War, Biggest? Smallest?, Bomb Squad) can each be played 3 times for free; after that, tapping one shows a card asking the child to get a grown-up. One non-consumable purchase (unlock_all) unlocks all four. The purchase screen, Restore Purchase and promo code redemption are only reachable after a parental gate (a math question), either from that card or from Settings > For grown-ups > Unlock all games.
The only links that leave the app are the author's Threads account, the privacy policy, the App Store page of our other app Tick-Tock Town (Settings > For grown-ups) and this app's App Store review page (Rate us). All of them are behind the same parental gate, as required for the Kids Category.
Stardust (the in-game currency used to feed the pet, buy it treats and trade for badges) is earned only by answering questions and cannot be bought; the only in-app purchase is unlock_all.
No login is needed. To see the pet and star map screens quickly, tap "Star Map" or "Pet" on the main menu.
Parental gate: solve the arithmetic shown, e.g. 5 + 2 × 13 = 31 (multiply first). Three wrong answers lock it for 30 seconds.
Fastest path to the purchase screen on a fresh install: close the name card (✕) → Settings → For grown-ups → Unlock all games → solve the gate → purchase card (price, Buy, Restore Purchase, Use a promo code).
Each of the four paid games can also be tried 3 times; after that a card appears with "Show a grown-up", which leads to the same gate.
The in-app purchase is not sold in China mainland, the EU or Vietnam, matching the app's availability.
Hidden outfits (unlocked at 40 and 50 badges), the legendary egg and trading stardust for a badge are gameplay rewards earned by playing; none can be bought.
```

> 不要在備註裡提「網頁版免費」（4.2 最低功能的風險）。審核前付費協議、銀行、稅表要全部「有效」，不然審核員看到「讀不到商品」會退件（2.1(b)）。

## 四、截圖與圖形

腳本：`node tools/store-screenshots.cjs`（需 `npm i --no-save playwright` 與系統 Chromium；`--feature` 產生 Google 主圖）。用真的遊戲（`index.html` 不改），種一份「玩了幾週」的存檔，固定亂數；流星那張由機器人打題目，每次略有不同。十張順序（Apple 最多 10 張；搜尋結果只顯示前三張）：**1 流星防衛戰**（第 4 波雷射打中的瞬間）、**2 錯題魔王**、**3 主選單**（五種遊戲，App 模式）、**4 星圖、5 炸彈拆除、6 幽靈競速、7 雙人拔河、8 哪個大？哪個小？**（加減題，答對亮答案）、**9 寵物、10 加減星圖**。每張上面有大字＋小字說明（`listing.json` 的 `shots`，字型 `tools/make-caption-fonts.py` 切到 `store/fonts/`），遊戲畫面縮小放下面；`--raw` 只截畫面、`--from <資料夾>` 重用原始畫面只改說明。主選單用 App 模式截（Apple 版假裝 iOS、Google 版假裝 Android），四個付費遊戲帶「免費試玩」牌子（Apple 2.3.2：截圖要看得出哪些要另外買）。三種語言各一套，輸出在 `store/screenshots/<裝置>/<語言>/`，JPEG（沒有透明度，Apple 不收有透明的圖）。

| 資料夾 | 像素 | 用在 | 備註 |
|---|---|---|---|
| `apple-iphone-6.9` | 1320 × 2868 | App Store iPhone 6.9" | **選填** |
| `apple-iphone-6.3` | 1206 × 2622 | App Store iPhone（Dynamic Island） | **必填** |
| `apple-ipad-13` | 2064 × 2752 | App Store iPad 13" | **必填**（專案支援 iPad） |
| `apple-duo-outer` | 1398 × 2034 | App Store iPhone Duo（外螢幕） | 選填，傳了商店頁會有「Made for iPhone Duo」徽章；2027 年 4 月起必填 |
| `apple-duo-inner` | 2007 × 2853 | App Store iPhone Duo（內螢幕，直向） | 同上 |
| `google-phone` | 1080 × 2160 | Play 手機截圖 | 2:1，Play 長短邊比上限 |
| `google-tablet-10` | 1600 × 2560 | Play 10 吋平板截圖 | 選填，有平板排名／推薦才需要 |
| `google-feature` | 1024 × 500 | Play 主圖（Feature graphic） | 必填；用圖示加標語畫的，**請你看過** |

- Apple 規格出處是 App Store Connect 說明頁（本次已讀）：iPhone Dynamic Island 1179×2556／1206×2622、iPad 13" 2064×2752／2048×2732，每種尺寸 1–10 張。若 Face ID 大螢幕那一欄仍被要求，補 1284×2778（`tools/store-screenshots.cjs` 的 `DEVICES` 加一行）。
- Google 的規格我查不到官方頁（網路被擋），數字來自搜尋結果與既有知識（手機截圖 2–8 張、短邊 ≥ 320、長邊 ≤ 3840 且比例不超過 2:1；主圖 1024×500；圖示 512×512 → 用 `assets/icon/icon-512.png`），**請在 Play Console 上傳時確認**。
- 截圖是遊戲原圖，沒有裝置外框與行銷標語。需要的話再另外設計。

''')
open(os.path.join(root, 'docs', 'store-listing.md'), 'w', encoding='utf-8').write('\n'.join(o))
print('ok')
