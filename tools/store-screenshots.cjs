#!/usr/bin/env node
// 商店截圖：用 Playwright 開真的遊戲（index.html 原封不動），種一份好看的存檔，依各商店的尺寸截出五張：
// 主選單、流星防衛戰、星圖、寵物、拔河、加減星圖。三種語言各一套。主選單用 App 模式（假的 window.Capacitor），四個付費遊戲帶「免費試玩」牌子（Apple 2.3.2）。輸出 store/screenshots/<裝置>/<語言>/<n>-<名>.jpg
// （JPEG：Apple 不收有透明度的圖，JPEG 沒有 alpha；檔案也小。）
//
// 用法：
//   npm i --no-save playwright      （只要 node 模組；瀏覽器用系統的 Chromium：CHROMIUM_PATH，預設 /opt/pw-browsers/chromium）
//   node tools/store-screenshots.cjs [--device apple-iphone-6.9,...] [--lang zh-Hant,en,ja] [--shot menu,meteor,map,pet,versus]
//   node tools/store-screenshots.cjs --feature      只做 Google Play 的 1024×500 主圖
// 流星那張靠「機器人」打題目（讀 #m-answer 的算式、按數字鍵），所以每次畫面不會一模一樣；其他張是固定的。
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');

// 各商店要的尺寸（像素 = CSS 寬高 × scale）。Apple：iPhone 6.9"／6.3"（Dynamic Island）、iPad 13"；Google：手機、10 吋平板
// 規格出處：docs/store-listing.md「截圖規格」。Apple 官方頁（App Store Connect 說明）列的是 1179×2556／1206×2622 與 2064×2752／2048×2732，
// 6.9" 的 1320×2868 是最大的 iPhone 尺寸，兩種都做，上傳時 Apple 會把大的縮給小的。
const DEVICES = {
  'apple-iphone-6.9': { w: 440, h: 956, s: 3, mobile: true },     // 1320×2868
  'apple-iphone-6.3': { w: 402, h: 874, s: 3, mobile: true },     // 1206×2622
  'apple-ipad-13':    { w: 1032, h: 1376, s: 2, mobile: false },  // 2064×2752
  'apple-duo-outer':  { w: 466, h: 678, s: 3, mobile: true },     // 1398×2034（iPhone Duo 外螢幕）
  'apple-duo-inner':  { w: 669, h: 951, s: 3, mobile: true },     // 2007×2853（iPhone Duo 內螢幕，直向）
  'google-phone':     { w: 360, h: 720, s: 3, mobile: true },     // 1080×2160（長邊不超過短邊 2 倍）
  'google-tablet-10': { w: 800, h: 1280, s: 2, mobile: false },   // 1600×2560
};
const LANGS = {
  'zh-Hant': { who: '小星', pet: '糰糰' },
  en:        { who: 'Star', pet: 'Mochi' },
  ja:        { who: 'ほし', pet: 'もち' },
  ko:        { who: '별이', pet: '몽실이' },
  es:        { who: 'Sol', pet: 'Copito' },
};
const SHOTS = ['meteor', 'boss', 'menu', 'map', 'bomb', 'memo', 'versus', 'cmp', 'pet', 'addmap'];   // Apple 最多 10 張；搜尋結果只看得到前三張：流星（好玩）、錯題魔王（好玩又會練錯題）、五種遊戲
// 每張上面加一大一小兩行說明（store/listing.json 各語言的 shots），遊戲畫面縮小放在下面。--raw 只截遊戲畫面、不加說明
const RAW = process.argv.includes('--raw');
const CAP = JSON.parse(fs.readFileSync(path.join(root, 'store', 'listing.json'), 'utf8'));
const os = require('os'), rawDir = process.env.RAW_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'jj-shots-'));   // 原始畫面留在這裡，改說明時用 --from 重用

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : (process.argv[i + 1] || '').split(','); };
const FROM = (arg('from', [''])[0]) || '';   // --from <資料夾>：不重玩，只用之前截好的原始畫面重新加說明（改了說明文字時用）
const devices = arg('device', Object.keys(DEVICES)), langs = arg('lang', Object.keys(LANGS)), shots = arg('shot', SHOTS);
const outRoot = path.join(root, 'store', 'screenshots');

// 種存檔：一個玩了幾個禮拜的孩子——大部分星星亮了、幾題還在練、寵物是成體、戴了幾樣配件
function seed(lang, name) {
  const hard = new Set(['6x7', '7x6', '6x8', '8x6', '7x8', '8x7', '7x9', '9x7', '8x9', '9x8', '6x9', '9x6', '7x7', '8x8']);
  const weak = new Set(['7x8', '8x7', '6x8', '8x6', '7x9', '9x7']);
  const fresh = new Set(['9x9', '8x9', '9x8', '6x9', '9x6', '4x9', '3x9']);
  const facts = {};
  for (let a = 1; a <= 9; a++) for (let b = 1; b <= 9; b++) {
    const k = a + 'x' + b, h = (a * 7 + b * 13) % 10;
    if (weak.has(k)) facts[k] = { n: 5, err: 0.55, t: 5200, w: 3 };
    else if (fresh.has(k)) continue;
    else if (hard.has(k) || h === 3) facts[k] = { n: 3, err: 0.2, t: 3900, w: 1 };
    else facts[k] = { n: 4 + h, err: 0.02, t: 1500 + h * 130 };
  }
  if (name === 'addmap' || name === 'cmp') {   // 加減星圖、哪個大（用加減題，讓人看得出可以練加減）：大部分亮了、進位退位的幾題還在練
    for (let a = 2; a <= 9; a++) for (let b = 2; b <= 9; b++) {
      const c = a + b, h = (a * 5 + b * 11) % 10, carry = c > 10;
      for (const k of [a + '+' + b, c + '-' + b]) {
        if (carry && (h === 1 || h === 4)) facts[k] = { n: 4, err: 0.5, t: 4800, w: 2 };
        else if (carry && h === 7) continue;
        else if (carry && h % 3 === 0) facts[k] = { n: 3, err: 0.2, t: 3600, w: 1 };
        else facts[k] = { n: 4 + h, err: 0.02, t: 1300 + h * 110 };
      }
    }
  }
  return {
    who: { cur: '', list: [{ id: '', name: LANGS[lang].who }], asked: true },
    save: {
      facts, retest: [],
      bests: { std: { meteor: 1840, sudden: 920, memo: 9, selfT: 2600, selfLoss: 0, cmpT: 27800, bomb: 58200 } },
      set: { what: name === 'addmap' || name === 'cmp' ? 'add' : 'mul', sound: !!process.env.JJ_SOUND, music: !!process.env.JJ_SOUND,   /* 預覽影片要錄聲音 */ sudden: false, seqLabel: true, tables: [1, 2, 3, 4, 5, 6, 7, 8, 9], lang },
      daily: { date: '', tasks: [], badges: 15, streak: 4, lastDone: '', starBase: 40, ans: 38, wrong: 3, log: {} },
      pet: { kind: 'cute', name: LANGS[lang].pet, dust: 126, fed: 380, wear: { head: 'star', face: 'glasses', neck: 'bowtie', side: 'balloon', back: '' }, released: [], sent: 0 },
    },
  };
}

function serve() {   // 小型靜態伺服器：不用 file://（字型與 localStorage 在 file:// 行為不同）
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.css': 'text/css', '.jpg': 'image/jpeg' };
  const srv = http.createServer((req, res) => {
    const f = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}

async function newPage(browser, dev, lang, base, name, plat, extra, init) {   // init：要在遊戲載入前先跑的程式（預覽影片錄聲音用）   // extra：另外的 context 設定（預覽影片用 recordVideo）
  const ctx = await browser.newContext({ viewport: { width: dev.w, height: dev.h }, deviceScaleFactor: dev.s, isMobile: dev.mobile, hasTouch: true, reducedMotion: 'no-preference', ...(extra || {}) });
  const page = await ctx.newPage(); const sd = seed(lang, name);
  if (name === 'menu') await page.addInitScript(([pl]) => {   // App 模式：付費遊戲顯示「免費試玩 N 次」（記憶翻牌已經試玩過 1 次）
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => pl, nativePromise: (n, m) => m === 'getPurchases' ? Promise.resolve({ purchases: [] }) : Promise.resolve({}) };
    localStorage.setItem('jiujiu-meteor-unlock', JSON.stringify({ ok: false, trial: { memo: 1 }, runs: 1, nudged: 0 }));
  }, [plat]);
  page.on('pageerror', e => console.error('  [pageerror]', e.message));
  await page.addInitScript(([sd]) => {
    localStorage.setItem('jiujiu-meteor-who', JSON.stringify(sd.who));
    const d = new Date(); const day = n => { const x = new Date(d); x.setDate(x.getDate() - n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    sd.save.daily.log = { [day(1)]: { s: 44, t: 2600, r: 'std', a: 41 }, [day(2)]: { s: 42, t: 2700, r: 'std', a: 35 }, [day(4)]: { s: 40, t: 2800, r: 'std', a: 30 }, [day(8)]: { s: 31, t: 3300, r: 'std', a: 22 } };
    localStorage.setItem('jiujiu-meteor-v1', JSON.stringify(sd.save));
    let s = 20261013; Math.random = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };   // 固定亂數：流星位置、星空、走動的寵物每次一樣
  }, [sd]);
  if (init) await page.addInitScript(init);
  await page.goto(base + '/index.html'); await page.waitForTimeout(1200);
  await page.evaluate(() => document.fonts && document.fonts.ready);
  return { ctx, page };
}

const out = (dev, lang, n, name) => { const d = path.join(outRoot, dev, lang); fs.mkdirSync(d, { recursive: true }); return path.join(d, `${n}-${name}.jpg`); };
const snap = (page, f) => page.screenshot({ path: f, type: 'jpeg', quality: 88 });

// 機器人：讀目前瞄準的題目（#m-answer 顯示「a × b = 」），按出答案；回傳打了幾題
async function meteorBot(page, until) {
  let n = 0;
  for (let i = 0; i < 1200 && !(await until()); i++) {
    const t = await page.textContent('#m-answer').catch(() => '');
    const m = /^\s*(\d+)\s*×\s*(\d+)\s*=\s*$/.exec(t || '');
    if (m) { const a = String(+m[1] * +m[2]); for (const ch of a) { await page.keyboard.press(ch); await page.waitForTimeout(90); } n++; await page.waitForTimeout(350); }
    else await page.waitForTimeout(200);
  }
  return n;
}

// 從題目文字算出答案（拔河用）
function solveQ(t) {
  t = (t || '').replace(/\s+/g, ' ').trim(); let m;
  if ((m = /^(\d+) × (\d+) =/.exec(t))) return +m[1] * +m[2];
  if ((m = /(\d+) × (\d+) = \D*$/.exec(t))) return +m[1] * +m[2];
  if ((m = /× (\d+) = (\d+)/.exec(t)) && !/^\d+ ×/.test(t)) return +m[2] / +m[1];
  if ((m = /^(\d+) × .*= (\d+)/.exec(t))) return +m[2] / +m[1];
  const nums = t.split(/[、,]/).map(x => x.trim()); const k = nums.findIndex(x => !/^\d+$/.test(x));
  if (nums.length >= 4 && k >= 0) { const v = nums.map(Number), d = k >= 2 ? v[1] - v[0] : v[3] - v[2]; return k > 0 ? v[k - 1] + d : v[1] - d; }
  return null;
}
async function shotMenu(page, f) { await page.waitForTimeout(2600); await snap(page, f); }   // 開場動畫（.intro）3 秒才拿掉，等它播完再截
// 流星防衛戰：截「打中的那一瞬間」——天上至少 3 顆流星、連擊 ×3 以上、雷射正打中一般的乘法題（數列題、反向題第一次看的人看不懂）
const meteorQ = page => page.evaluate(() => {   // 讀目前瞄準的題目，答案格換成 ?
  const a = document.querySelector('#m-answer .aq'); if (!a || a.classList.contains('dim')) return null;
  let s = '', slot = false;
  for (const n of a.childNodes) {
    if (n.classList && n.classList.contains('qlab')) continue;
    if (n.classList && n.classList.contains('slot')) { if (!slot) s += ' ? '; slot = true; continue; }
    slot = false; s += n.textContent;
  }
  s = s.replace(/\s+/g, ' ').trim();
  return { s, plain: !a.querySelector('.qlab') && /^\d+ × \d+ = \?$/.test(s) };
});
async function shotMeteor(page, f) {
  // 數畫面上有幾顆流星：流星的算式是用 canvas fillText 畫的，記下最近 60ms 內畫過的不同算式
  await page.evaluate(() => {
    window.__mt = {}; const ft = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t) { if (/×|、/.test(String(t))) window.__mt[String(t)] = performance.now(); return ft.apply(this, arguments); };
  });
  const onScreen = () => page.evaluate(() => {   // 一顆數列題流星有兩行「、」，算半顆
    const e = Object.entries(window.__mt).filter(([, t]) => performance.now() - t < 400).map(([k]) => k);
    return e.filter(k => /^[\d?]+ × [\d?]+( = \d+)?$/.test(k)).length + Math.ceil(e.filter(k => /^[\d?]+(、|, ?)[\d?]+$/.test(k)).length / 2);
  });
  const num = async sel => +(/(\d+)/.exec((await page.textContent(sel).catch(() => '')) || '') || [0, 0])[1];
  await page.evaluate(() => {   // 可以停住的 requestAnimationFrame：__hold 為 true 時不再畫下一格
    const raf = window.requestAnimationFrame.bind(window); window.__hold = false;
    window.requestAnimationFrame = cb => window.__hold ? 0 : raf(cb);
  });
  await page.click('#go-meteor'); await page.click('[data-sd="0"]');
  await page.waitForTimeout(3600);   // 倒數
  let waited = 0;
  for (let i = 0; i < 900; i++) {
    if (await page.isVisible('#o-result').catch(() => false)) break;   // 輸掉了：重玩
    const q = await meteorQ(page); if (!q) { await page.waitForTimeout(200); continue; }
    const wv = await num('#m-wave'); if (wv <= 4 && waited < 12 && (await onScreen()) < (wv <= 1 ? 2 : wv <= 3 ? 3 : 4)) { waited++; await page.waitForTimeout(250); continue; }   // 最多等 3 秒，不然最低那顆會掉下來
    waited = 0;   // 等天上有 3 顆再打（只等前三波：之後流星本來就多，等太久會掉心）
    const a = solveQ(q.s); if (a == null || !Number.isFinite(a)) { if (process.env.MET_LOG) console.error('  [meteor] ??', JSON.stringify(q.s)); await page.waitForTimeout(200); continue; }
    const d = String(a), ready = q.plain && (i > 700 || (await onScreen()) >= 4) && (await num('#m-combo')) >= 20 && (await num('#m-wave')) >= 4 && (await onScreen()) >= 2;
    if (ready) {   // 按最後一個數字後讓遊戲跑幾格（雷射 0.2 秒、爆炸火花），然後停住畫面再截：每次都截到雷射打中的那一格
      for (const ch of d.slice(0, -1)) { await page.keyboard.press(ch); await page.waitForTimeout(60); }
      await page.keyboard.press(d.slice(-1)); await page.waitForTimeout(+(process.env.MET_DELAY || 90));
      await page.evaluate(() => { window.__hold = true; }); await page.waitForTimeout(50);
      await snap(page, f); return;
    }
    for (const ch of d) { await page.keyboard.press(ch); await page.waitForTimeout(90); }
    if (process.env.MET_LOG) console.error('  [meteor]', q.s, await num('#m-combo'), await num('#m-wave'), await onScreen());
    await page.waitForTimeout(350);
  }
  if (!lastTry) throw new Error('RETRY');
  console.error('  [meteor] 等不到好時機，照現在的畫面截'); await snap(page, f);
}
// 錯題魔王：一路打到第 5 波，等魔王進到畫面（約 8 秒）；有飛彈就按「發射」截飛彈飛過去的那一刻，沒有就截雷射打中魔王
async function shotBoss(page, f) {
  await page.evaluate(() => { const raf = window.requestAnimationFrame.bind(window); window.__hold = false; window.requestAnimationFrame = cb => window.__hold ? 0 : raf(cb); });
  await page.click('#go-meteor'); await page.click('[data-sd="0"]');
  await page.waitForTimeout(3600);
  const num = async sel => +(/(\d+)/.exec((await page.textContent(sel).catch(() => '')) || '') || [0, 0])[1];
  const freeze = async ms => { await page.waitForTimeout(ms); await page.evaluate(() => { window.__hold = true; }); await page.waitForTimeout(50); await snap(page, f); };
  let bossAt = 0, lastAns = 0;
  for (let i = 0; i < 2000; i++) {
    if (await page.isVisible('#o-result').catch(() => false)) break;
    const wv = await num('#m-wave');
    if (wv >= 5 && !bossAt) bossAt = Date.now();
    if (bossAt && Date.now() - bossAt > +(process.env.BOSS_WAIT || 14000)) {   // 等魔王掉到畫面中間
      const bq = await meteorQ(page);
      if (bq && /(^|\D)1 ×|× 1(\D|$)/.test(bq.s)) { const a = solveQ(bq.s); for (const ch of String(a)) await page.keyboard.press(ch); await page.waitForTimeout(600); continue; }   // ×1 的題目不好看，先打掉換一題
      if (await page.isVisible('#m-fire2')) { await page.keyboard.press('Space'); return freeze(+(process.env.BOSS_DELAY || 450)); }
      const q = await meteorQ(page), a = q && solveQ(q.s);
      if (a != null && Number.isFinite(a)) { const d = String(a); for (const ch of d.slice(0, -1)) { await page.keyboard.press(ch); await page.waitForTimeout(60); } await page.keyboard.press(d.slice(-1)); return freeze(90); }
    }
    const q = await meteorQ(page); if (!q || (bossAt && Date.now() - lastAns < 7000)) { await page.waitForTimeout(200); continue; }   // 魔王來了就慢慢打（每 7 秒一題），不要太快打倒
    const a = solveQ(q.s); if (a == null || !Number.isFinite(a)) { await page.waitForTimeout(200); continue; }
    for (const ch of String(a)) { await page.keyboard.press(ch); await page.waitForTimeout(70); }
    lastAns = Date.now(); await page.waitForTimeout(250);
  }
  if (!lastTry) throw new Error('RETRY');
  console.error('  [boss] 等不到魔王，照現在的畫面截'); await snap(page, f);
}
async function shotMap(page, f) { await page.click('#go-map'); await page.waitForTimeout(800); await snap(page, f); }
async function shotPet(page, f) { await page.click('#go-pet'); await page.waitForTimeout(1200); await snap(page, f); }
async function shotVersus(page, f) {
  await page.click('#go-versus'); await page.waitForTimeout(500); await page.click('#v-start'); await page.waitForTimeout(3600);
  // 小隊長（下方）連答幾題把繩子往下拉，機器人偶爾也答
  for (let i = 0; i < 4; i++) {
    for (let tries = 0; tries < 20; tries++) {
      const t = await page.evaluate(() => { const q = document.querySelector('#v-bot [data-q]'); return [...q.childNodes].map(n => n.nodeType === 3 ? n.textContent : (n.classList && n.classList.contains('qlab') ? '' : (/^\d+$/.test(n.textContent.trim()) || /[×=、,]/.test(n.textContent) ? n.textContent : ' ? '))).join(' '); });
      const ans = solveQ(t);   // 數列題也算得出來（不然機器人會一直拉，截到「機器人贏了」）
      if (ans != null && Number.isFinite(ans)) {
        for (const ch of String(ans)) { await page.click(`#v-bot [data-pad] .key >> text="${ch}"`, { timeout: 2000 }).catch(() => {}); await page.waitForTimeout(120); }
        break;
      }
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(700);
  }
  await snap(page, f);
}
async function shotAddMap(page, f) { await page.click('#go-map'); await page.waitForTimeout(800); const t = await page.$('#map-tabs [data-tab="add"], #map-tabs button:last-child'); if (t && !(await t.getAttribute('aria-pressed') === 'true')) await t.click().catch(() => {}); await page.waitForTimeout(500); await snap(page, f); }
// 記憶翻牌：自己玩，先配好 3 對，再翻開一對剛好配到的那一刻（下面寫著 6 × 4 = 8 × 3 = 24）
async function shotMemo(page, f) {
  await page.click('#go-memo'); await page.waitForTimeout(500); await page.click('#mm-start'); await page.waitForTimeout(3600);
  const vals = await page.evaluate(() => [...document.querySelectorAll('#mm-grid .fr')].map(e => { const m = /(\d+)\s*([+−×])\s*(\d+)/.exec(e.textContent); return m ? (m[2] === '×' ? m[1] * m[3] : m[2] === '+' ? +m[1] + +m[3] : m[1] - m[3]) : +e.textContent; }));
  const pairs = []; const used = new Set();
  vals.forEach((v, i) => { if (used.has(i)) return; const j = vals.findIndex((w, k) => k !== i && !used.has(k) && w === v); used.add(i); used.add(j); pairs.push([i, j]); });
  const eqs = await page.evaluate(() => [...document.querySelectorAll('#mm-grid .fr')].map(e => /[×+−]/.test(e.textContent)));
  pairs.sort((p, q) => (eqs[q[0]] && eqs[q[1]]) - (eqs[p[0]] && eqs[p[1]]));   // 最後翻的那一對最好兩張都是算式
  const last = pairs.shift();
  const flip = async i => { await page.click(`#mm-grid .mcard >> nth=${i}`); await page.waitForTimeout(450); };
  for (const [i, j] of pairs.slice(0, 3)) { await flip(i); await flip(j); await page.waitForTimeout(500); }
  const miss = pairs[3]; await flip(miss[0]); await flip(pairs[4][0]); await page.waitForTimeout(1300);   // 翻錯一次（次數多一點才像真的在玩）
  await flip(last[0]); await flip(last[1]); await page.waitForTimeout(700);
  await snap(page, f);
}
// 炸彈拆除：點掉兩個倍數（引線燒到一半、找到 2 個）
async function shotBomb(page, f) {
  await page.click('#go-bomb'); await page.waitForTimeout(3600);
  const n = +(await page.textContent('#bm-n'));
  const idx = await page.evaluate(n => [...document.querySelectorAll('#bm-tiles button')].map((b, i) => [+b.textContent, i]).filter(x => x[0] % n === 0).map(x => x[1]), n);
  await page.waitForTimeout(2500);
  for (const i of idx.slice(0, 2)) { await page.click(`#bm-tiles button >> nth=${i}`); await page.waitForTimeout(1400); }
  await page.waitForTimeout(1500);
  await snap(page, f);
}
// 哪個大？哪個小？：加減題，答對兩題，第三題點對、三個答案亮出來的那一刻
async function shotCmp(page, f) {
  await page.click('#go-cmp'); await page.waitForTimeout(3600 + 800);
  for (let i = 0; i < 3; i++) {
    const k = await page.evaluate(() => {
      const big = document.querySelector('#c-ask').classList.contains('big');
      const v = [...document.querySelectorAll('#c-opts button')].map(b => { const m = /(\d+)\s*([+−×-])\s*(\d+)/.exec(b.textContent); return !m ? NaN : m[2] === '+' ? +m[1] + +m[3] : m[2] === '×' ? m[1] * m[3] : m[1] - m[3]; });
      return v.indexOf(big ? Math.max(...v) : Math.min(...v));
    });
    await page.click(`#c-opts button >> nth=${k}`);
    if (i === 2) { await page.waitForTimeout(350); break; }
    await page.waitForTimeout(1400 + i * 300);
  }
  await snap(page, f);
}
let lastTry = true;
const SHOTFN = { boss: shotBoss, menu: shotMenu, meteor: shotMeteor, map: shotMap, pet: shotPet, versus: shotVersus, addmap: shotAddMap, memo: shotMemo, bomb: shotBomb, cmp: shotCmp };

async function feature(browser, base) {
  const L = JSON.parse(fs.readFileSync(path.join(root, 'store', 'listing.json'), 'utf8'));
  for (const lang of Object.keys(LANGS)) {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 }); const page = await ctx.newPage();
    const g = L[lang].graphic;
    const html = `<!doctype html><html lang="${lang === 'zh-Hant' ? 'zh-Hant-TW' : lang}"><head><meta charset="utf-8"><style>
      @font-face{font-family:'Chiron GoRound TC';font-weight:900;src:url(/assets/fonts/chiron-900.woff2) format('woff2')}
      @font-face{font-family:'Chiron GoRound TC';font-weight:700;src:url(/assets/fonts/chiron-700.woff2) format('woff2')}
      @font-face{font-family:'Zen Maru Gothic';font-weight:900;src:url(/assets/fonts/zenmaru-900.woff2) format('woff2')}
      @font-face{font-family:'Zen Maru Gothic';font-weight:700;src:url(/assets/fonts/zenmaru-700.woff2) format('woff2')}
      @font-face{font-family:'Lilita One';src:url(/assets/fonts/lilita.woff2) format('woff2')}
      html,body{margin:0;width:1024px;height:500px;overflow:hidden}
      body{background:radial-gradient(120% 140% at 80% 0%,#1d3d78 0%,#11223a 45%,#08111f 100%);font-family:${lang === 'ja' ? "'Zen Maru Gothic'" : "'Chiron GoRound TC'"},system-ui,sans-serif;color:#f2f6fb;position:relative}
      .star{position:absolute;width:3px;height:3px;border-radius:50%;background:#fff;opacity:.8}
      .icon{position:absolute;left:64px;top:90px;width:320px;height:320px;border-radius:70px;box-shadow:0 18px 50px rgba(0,0,0,.55),0 0 0 4px rgba(255,210,63,.35)}
      .t{position:absolute;left:430px;right:40px;top:110px}
      h1{margin:0;font-size:${lang === 'en' ? 78 : 104}px;line-height:1.05;font-weight:900;color:#ffd23f;text-shadow:0 5px 0 #a87a00,0 10px 24px rgba(0,0,0,.5);letter-spacing:2px}
      p{margin:26px 0 0;font-size:${lang === 'en' ? 36 : 40}px;line-height:1.35;font-weight:700;color:#cfe8ff;text-wrap:balance}
      .badge{position:absolute;right:40px;bottom:30px;font-size:22px;font-weight:700;color:#5ff2d0;border:2px solid rgba(95,242,208,.5);border-radius:999px;padding:6px 18px;background:rgba(8,17,31,.5)}
    </style></head><body>
      ${Array.from({ length: 46 }, (_, i) => `<i class="star" style="left:${(i * 197) % 1024}px;top:${(i * 83) % 500}px;opacity:${0.3 + (i % 5) * 0.15}"></i>`).join('')}
      <img class="icon" src="/assets/icon/icon-512.png">
      <div class="t"><h1>${g.title}</h1><p>${g.tagline}</p></div>
      <div class="badge">${g.badge}</div>
    </body></html>`;
    const f = path.join(outRoot, 'google-feature', lang); fs.mkdirSync(f, { recursive: true });
    await page.setContent(html.replace(/url\(\//g, `url(${base}/`).replace('src="/', `src="${base}/`));
    await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(f, 'feature-1024x500.jpg'), type: 'jpeg', quality: 88 });
    await ctx.close(); console.log('feature', lang);
  }
}

const capFont = n => 'data:font/woff2;base64,' + fs.readFileSync(path.join(root, 'store', 'fonts', n + '.woff2')).toString('base64');   // 用 data: 內嵌：setContent 的頁面是 about:blank，跨來源載字型會被擋（之前說明字都掉到系統字）
// 說明文字：夜空底，上面大字（黃）＋小字，遊戲畫面縮成 78% 高、圓角放在下面；尺寸跟原本的截圖一樣
async function caption(browser, base, dev, lang, name, raw, f) {
  const [t1, t2] = CAP[lang].shots[name];
  const ctx = await browser.newContext({ viewport: { width: dev.w, height: dev.h }, deviceScaleFactor: dev.s }); const page = await ctx.newPage();
  const img = 'data:image/jpeg;base64,' + fs.readFileSync(raw).toString('base64');
  const fam = lang === 'ja' ? "'CapJa'" : "'Cap'", big = Math.min(dev.w * 0.08, 60);
  const html = `<!doctype html><html lang="${lang === 'zh-Hant' ? 'zh-Hant-TW' : lang}"><head><meta charset="utf-8"><style>
    @font-face{font-family:'Cap';font-weight:900;src:url(${capFont('cap-chiron-900')}) format('woff2')}
    @font-face{font-family:'Cap';font-weight:700;src:url(${capFont('cap-chiron-700')}) format('woff2')}
    @font-face{font-family:'CapJa';font-weight:900;src:url(${capFont('cap-zenmaru-900')}) format('woff2')}
    @font-face{font-family:'CapJa';font-weight:700;src:url(${capFont('cap-zenmaru-700')}) format('woff2')}
    html,body{margin:0;width:${dev.w}px;height:${dev.h}px;overflow:hidden}
    body{background:radial-gradient(120% 70% at 75% 0%,#24508f 0%,#142a4a 45%,#08111f 100%);font-family:${fam},system-ui,sans-serif;color:#f2f6fb;display:flex;flex-direction:column;align-items:center}
    .star{position:absolute;border-radius:50%;background:#fff}
    .cap{flex:1;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:0 ${Math.round(dev.w * 0.06)}px;box-sizing:border-box;width:100%;position:relative}
    h1{margin:0;font-size:${big}px;line-height:1.2;font-weight:900;color:#ffd23f;text-shadow:0 3px 0 #a87a00,0 6px 18px rgba(0,0,0,.45);text-wrap:balance;word-break:keep-all}
    p{margin:${Math.round(big * 0.3)}px 0 0;font-size:${Math.round(big * 0.56)}px;line-height:1.3;font-weight:700;color:#cfe8ff;text-wrap:balance;word-break:keep-all}
    .shot{height:${Math.round(dev.h * 0.78)}px;border-radius:${Math.round(dev.w * 0.05)}px ${Math.round(dev.w * 0.05)}px 0 0;border:2px solid rgba(255,255,255,.18);border-bottom:0;box-shadow:0 -6px 40px rgba(95,242,208,.18),0 0 0 6px rgba(8,17,31,.6);display:block;position:relative}
  </style></head><body>
    ${Array.from({ length: 30 }, (_, i) => `<i class="star" style="left:${(i * 137) % dev.w}px;top:${(i * 53) % Math.round(dev.h * 0.22)}px;width:${1 + i % 3}px;height:${1 + i % 3}px;opacity:${0.25 + (i % 5) * 0.12}"></i>`).join('')}
    <div class="cap"><h1>${t1}</h1><p>${t2}</p></div>
    <img class="shot" src="${img}">
  </body></html>`;
  await page.setContent(html); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(200);
  await page.evaluate(() => {   // 大字最多兩行、小字一行為主：放不下就縮
    const h1 = document.querySelector('h1'), p = document.querySelector('p'), lh = e => parseFloat(getComputedStyle(e).lineHeight);
    for (let i = 0; i < 30 && h1.offsetHeight > lh(h1) * 2.1; i++) h1.style.fontSize = parseFloat(getComputedStyle(h1).fontSize) * 0.95 + 'px';
    for (let i = 0; i < 30 && p.offsetHeight > lh(p) * 2.1; i++) p.style.fontSize = parseFloat(getComputedStyle(p).fontSize) * 0.95 + 'px';
  });
  await page.screenshot({ path: f, type: 'jpeg', quality: 88 }); await ctx.close();
}

module.exports = { seed, serve, newPage, meteorQ, solveQ, LANGS };   // tools/store-preview.cjs 用
if (require.main === module) (async () => {
  const srv = await serve(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  try {
    if (process.argv.includes('--feature')) { await feature(browser, base); return; }
    for (const dn of devices) for (const lang of langs) for (const name of shots) {
      const n = SHOTS.indexOf(name) + 1;
      for (let attempt = 1; attempt <= 3; attempt++) {   // 流星、魔王靠機器人玩，偶爾輸掉（電腦忙的時候）：重玩，最多 3 次
        const { ctx, page } = await newPage(browser, DEVICES[dn], lang, base, name, dn.startsWith('apple') ? 'ios' : 'android');
        lastTry = attempt === 3;
        try {
          const f = out(dn, lang, n, name), raw = RAW ? f : path.join(rawDir, `${dn}-${lang}-${name}.jpg`);
          if (FROM) fs.copyFileSync(path.join(FROM, `${dn}-${lang}-${name}.jpg`), raw); else await SHOTFN[name](page, raw);
          if (!RAW) await caption(browser, base, DEVICES[dn], lang, name, raw, f);
          console.log(dn, lang, name); await ctx.close(); break;
        }
        catch (e) { await ctx.close(); if (e.message === 'RETRY') { console.error('  retry', dn, lang, name); continue; } console.error('FAIL', dn, lang, name, e.message); process.exitCode = 1; break; }
      }
    }
  } finally { await browser.close(); srv.close(); }
})();
