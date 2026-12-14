#!/usr/bin/env node
// App Store 預覽影片（App Preview）：用真的遊戲錄影，剪成約 28 秒、每段下面加一行字。
// Apple 規格：iPhone 6.9"／6.5" 886×1920 直式、15～30 秒、最高 30fps、H.264（.mp4）、聲音要立體聲 AAC（錄遊戲自己合成的音樂與音效）。
// 用法：node tools/store-preview.cjs [--lang zh-Hant,en,...]   輸出 store/preview/<語言>/preview-886x1920.mp4
// 段落與字幕在 store/listing.json 各語言的 preview（[片段, 字幕]），片段：meteor、drop、boss、memo、bomb、versus、map、pet。
// 聲音：各段只錄音效（音樂關），音樂另外在主選單錄一整條（bed）墊在底下，段落切換時音樂才不會斷掉重來（照滴答小鎮；主選單的曲子沒有低音鼓）。
// 流星、魔王靠機器人玩，每次略有不同；跑一種語言約 5 分鐘。需要 ffmpeg。
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const S = require('./store-screenshots.cjs');
const root = path.join(__dirname, '..');
const DEV = { w: 443, h: 960, s: 2, mobile: true };   // 886×1920
const SEC = { meteor: 6, drop: 3.5, boss: 5, memo: 4, bomb: 3.5, versus: 2.5, map: 2.5, pet: 2.5 };   // 每段幾秒（合計 29.5，Apple 上限 30）
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : (process.argv[i + 1] || '').split(','); };
const langs = arg('lang', ['zh-Hant', 'en', 'ja', 'ko', 'es']);
const L = JSON.parse(fs.readFileSync(path.join(root, 'store', 'listing.json'), 'utf8'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jj-prev-'));
const capFont = n => 'data:font/woff2;base64,' + fs.readFileSync(path.join(root, 'store', 'fonts', n + '.woff2')).toString('base64');   // 用 data: 內嵌：setContent 的頁面是 about:blank，跨來源載字型會被擋（之前說明字都掉到系統字）
const CAP_BOTTOM = 70;   // 字幕離畫面底部幾 px（放在數字鍵盤上，不擋上面的流星、魔王）
process.env.JJ_SOUND = '1';   // 種存檔時把音樂、音效打開
const wait = ms => new Promise(r => setTimeout(r, ms));

// 開一個會錄影的頁面：用 Chrome 的畫面串流（CDP screencast）收原解析度的 JPEG（Playwright 內建錄影只錄 CSS 像素，會糊）
// 回傳 page、ctx、t（從開始錄起過了幾秒）；done() 把收到的畫格照時間排成 30fps 的 mp4
// 錄遊戲的聲音：遊戲只有一個 AudioContext，所有聲音都接到 destination；換成一個同時接到喇叭和錄音的節點
const audioTap = () => {
    const AC = window.AudioContext, realDest = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination').get;
    window.AudioContext = window.webkitAudioContext = class extends AC {
      constructor(o) {
        super(o); const d = realDest.call(this), tap = this.createGain(), ms = this.createMediaStreamDestination();
        tap.connect(d); tap.connect(ms); this._tap = tap;
        const mr = new MediaRecorder(ms.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 192000 }), chunks = [];
        mr.ondataavailable = e => e.data.size && chunks.push(e.data); mr.start(500);
        window.__aud = { at: Date.now() / 1000, stop: () => new Promise(r => { mr.onstop = async () => { const b = new Uint8Array(await new Blob(chunks).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); r(btoa(s)); }; mr.stop(); }) };
      }
      get destination() { return this._tap || realDest.call(this); }
    };
  };
const musicOff = () => { const k = 'jiujiu-meteor-v1', d = JSON.parse(localStorage.getItem(k)); d.set.music = false; localStorage.setItem(k, JSON.stringify(d)); };
async function rec(browser, base, lang, name, music = false) {
  const { ctx, page } = await S.newPage(browser, DEV, lang, base, name, 'ios', undefined, music ? audioTap : `(${audioTap})();(${musicOff})();`);
  const dir = fs.mkdtempSync(path.join(tmp, name + '-')), frames = [], t0 = Date.now() / 1000;
  const cdp = await ctx.newCDPSession(page);
  cdp.on('Page.screencastFrame', e => {
    const f = path.join(dir, `f${String(frames.length).padStart(6, '0')}.jpg`);
    fs.writeFileSync(f, Buffer.from(e.data, 'base64')); frames.push([f, Date.now() / 1000]);   // 用收到的時間（metadata.timestamp 跟 Date.now 對不上）
    cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 886, maxHeight: 1920, everyNthFrame: 1 });
  return { ctx, page, cdp, frames, dir, t0, t: () => Date.now() / 1000 - t0 };
}
async function done(r) {
  await r.cdp.send('Page.stopScreencast').catch(() => {}); await wait(200);
  // 聲音：存成 .webm，記下從錄影開始過了幾秒才開始（第一次出聲時才建 AudioContext）
  const au = await r.page.evaluate(async () => window.__aud ? { at: window.__aud.at, b: await window.__aud.stop() } : null).catch(() => null);
  await r.ctx.close();
  if (au) { fs.writeFileSync(r.dir + '.webm', Buffer.from(au.b, 'base64')); r.aud = { file: r.dir + '.webm', off: au.at - r.t0 }; }
  const fr = r.frames, list = path.join(r.dir, 'list.txt');
  // 畫面沒變時 Chrome 不送新畫格：每格的長度＝到下一格的時間；第一格補到從 t0 開始
  const lines = fr.map(([f, ts], i) => `file '${f}'\nduration ${Math.max(0.001, (i + 1 < fr.length ? fr[i + 1][1] : ts + 0.5) - (i ? ts : r.t0)).toFixed(4)}`);
  fs.writeFileSync(list, lines.join('\n') + `\nfile '${fr[fr.length - 1][0]}'\n`);
  const out = r.dir + '.mp4';
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'scale=886:1920,fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'fast', '-crf', '16', out]);
  return { file: out, aud: r.aud };
}

// 流星：機器人一路打到魔王，記下「第 3 波」「第一次拿到道具」「發射飛彈」的時間
async function meteor(browser, base, lang) {
  const r = await rec(browser, base, lang, 'meteor'), page = r.page, ev = {};
  const num = async sel => +(/(\d+)/.exec((await page.textContent(sel).catch(() => '')) || '') || [0, 0])[1];
  await page.evaluate(() => {   // 數畫面上有幾顆流星（同截圖腳本）
    window.__mt = {}; const ft = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t) { window.__mt[String(t)] = performance.now(); return ft.apply(this, arguments); };
  });
  const onScreen = () => page.evaluate(() => { const e = Object.entries(window.__mt).filter(([, t]) => performance.now() - t < 400).map(([k]) => k); return e.filter(k => /^[\d?]+ × [\d?]+( = \d+)?$/.test(k)).length + Math.ceil(e.filter(k => /^[\d?]+(、|, ?)[\d?]+$/.test(k)).length / 2); });
  await page.click('#go-meteor'); await page.click('[data-sd="0"]'); await wait(3600);
  let bossAt = 0, bossT = 0, lastAns = 0, waited = 0, over = false;
  for (let i = 0; i < 2500 && !ev.fire; i++) {
    if (await page.isVisible('#o-result').catch(() => false)) { over = true; break; }   // 輸了：不拿這次（魔王段會拍到結果卡），外層重錄
    const wv = await num('#m-wave');
    if (wv >= 4 && !ev.w3) ev.w3 = r.t();   // 第 4 波：天上流星多
    if (wv >= 2 && !ev.drop && await page.evaluate(() => ['#m-freeze', '#m-dbl', '#m-inv'].some(s => !document.querySelector(s).hidden) || !document.querySelector('#m-fire').hidden)) ev.drop = r.t() - 0.4;
    if (wv >= 5 && !bossAt) { bossAt = Date.now(); bossT = r.t(); }
    if (bossAt && wv >= 6) { ev.fire = Math.min(r.t() - 4, bossT + 12); break; }   // 沒拿到飛彈、魔王已經打倒：用魔王還在場的那一段
    if (bossAt && Date.now() - bossAt > 12000 && await page.isVisible('#m-fire2')) { await page.keyboard.press('Space'); ev.fire = r.t(); break; }
    const q = await S.meteorQ(page);
    if (!q || (bossAt && Date.now() - lastAns < 4000)) { await wait(150); continue; }
    if (!bossAt && waited < 12 && (await onScreen()) < (wv <= 1 ? 2 : 3)) { waited++; await wait(250); continue; }   // 讓天上同時有 2～3 顆再打，畫面才熱鬧
    waited = 0;
    const a = S.solveQ(q.s); if (a == null || !Number.isFinite(a)) { await wait(150); continue; }
    for (const ch of String(a)) { await page.keyboard.press(ch); await wait(70); }
    lastAns = Date.now(); await wait(bossAt ? 200 : 450);
  }
  if (!ev.fire && bossAt && !over) ev.fire = r.t();   // 沒有飛彈：就用魔王出現後的畫面（打雷射）
  // 魔王段：發射後再打幾題，讓魔王扣血
  for (let k = 0; k < 4; k++) { const q = await S.meteorQ(page), a = q && S.solveQ(q.s); if (a != null && Number.isFinite(a)) for (const ch of String(a)) { await page.keyboard.press(ch); await wait(80); } await wait(900); }
  return { ...(await done(r)), ev };
}
async function bomb(browser, base, lang) {
  const r = await rec(browser, base, lang, 'bomb'), page = r.page;
  await page.click('#go-bomb'); await wait(3300); const ev = { start: r.t() };
  const n = +(await page.textContent('#bm-n'));
  const idx = await page.evaluate(n => [...document.querySelectorAll('#bm-tiles button')].map((b, i) => [+b.textContent, i]).filter(x => x[0] % n === 0).map(x => x[1]), n);
  for (const i of idx) { await page.click(`#bm-tiles button >> nth=${i}`); await wait(420); }
  await wait(1800); return { ...(await done(r)), ev };
}
async function versus(browser, base, lang) {
  const r = await rec(browser, base, lang, 'versus'), page = r.page;
  await page.click('#go-versus'); await wait(500); await page.click('#v-start'); await wait(3500); const ev = { start: r.t() };
  for (let i = 0; i < 4; i++) {
    const t = await page.evaluate(() => { const q = document.querySelector('#v-bot [data-q]'); return [...q.childNodes].map(n => n.nodeType === 3 ? n.textContent : (n.classList && n.classList.contains('qlab') ? '' : (/^\d+$/.test(n.textContent.trim()) || /[×=、,]/.test(n.textContent) ? n.textContent : ' ? '))).join(' '); });
    const a = S.solveQ(t); if (a != null && Number.isFinite(a)) for (const ch of String(a)) { await page.click(`#v-bot [data-pad] .key >> text="${ch}"`, { timeout: 2000 }).catch(() => {}); await wait(110); }
    await wait(450);
  }
  return { ...(await done(r)), ev };
}
// 記憶翻牌：自己玩，先配兩對，再翻一對不一樣的（會蓋回去），再配一對
const mmVal = t => { t = t.replace(/\s/g, '').replace('−', '-'); let m; if ((m = /^(\d+)×(\d+)$/.exec(t))) return m[1] * m[2]; if ((m = /^(\d+)\+(\d+)$/.exec(t))) return +m[1] + +m[2]; if ((m = /^(\d+)-(\d+)$/.exec(t))) return m[1] - m[2]; return +t; };
async function memo(browser, base, lang) {
  const r = await rec(browser, base, lang, 'memo'), page = r.page;
  await wait(2800); await page.click('#go-memo'); await wait(600); await page.click('#mm-start'); await wait(3600);
  const v = (await page.$$eval('#mm-grid .mcard .fr', els => els.map(e => e.textContent))).map(mmVal), pairs = [], used = new Set();
  v.forEach((x, i) => { if (used.has(i)) return; const j = v.findIndex((y, k) => k > i && y === x && !used.has(k)); if (j > 0) { pairs.push([i, j]); used.add(i); used.add(j); } });
  const ev = { start: r.t() - 0.2 }, flip = async i => { await page.click(`#mm-grid .mcard[data-i="${i}"]`); await wait(650); };
  for (const [a, b] of pairs.slice(0, 2)) { await flip(a); await flip(b); await wait(250); }
  if (pairs.length > 3) { await flip(pairs[2][0]); await flip(pairs[3][0]); await wait(900); }
  if (pairs[2]) { await flip(pairs[2][0]); await flip(pairs[2][1]); }
  await wait(1500); return { ...(await done(r)), ev };
}
async function map(browser, base, lang) {
  const r = await rec(browser, base, lang, 'map'), page = r.page;
  await wait(2800); await page.click('#go-map'); const ev = { start: r.t() + 0.2 };
  await wait(900); await page.click('#grid99 button >> nth=56').catch(() => {}); await wait(2000);
  return { ...(await done(r)), ev };
}
async function pet(browser, base, lang) {
  const r = await rec(browser, base, lang, 'pet'), page = r.page;
  await wait(2800); await page.click('#go-pet'); await wait(700); const ev = { start: r.t() };
  for (let i = 0; i < 2; i++) { await page.click('#pet-care [data-care]:not(.locked) >> nth=0').catch(() => {}); await wait(1000); }   // 照顧牠：買點心（1.6 起沒有餵星塵鈕）
  await wait(800); return { ...(await done(r)), ev };
}

// 字幕圖：886 寬的透明 PNG，深色圓角底＋黃色大字（跟截圖說明同一套字型）
async function capPng(browser, base, lang, text, f) {
  const ctx = await browser.newContext({ viewport: { width: 886, height: 200 }, deviceScaleFactor: 1 }); const page = await ctx.newPage();
  const fam = lang === 'ja' ? 'CapJa' : 'Cap';
  await page.setContent(`<html><head><style>
    @font-face{font-family:'Cap';font-weight:900;src:url(${capFont('cap-chiron-900')})}
    @font-face{font-family:'CapJa';font-weight:900;src:url(${capFont('cap-zenmaru-900')})}
    html,body{margin:0;background:transparent}
    div{margin:20px auto 0;width:fit-content;max-width:820px;box-sizing:border-box;padding:18px 34px;border-radius:40px;background:rgba(8,17,31,.82);border:3px solid rgba(255,210,63,.55);
      font:900 ${lang === 'en' || lang === 'es' ? 52 : 60}px/1.2 '${fam}',system-ui;color:#ffd23f;text-align:center;text-wrap:balance;text-shadow:0 3px 0 #a87a00}
  </style></head><body><div>${text}</div></body></html>`);
  await page.evaluate(() => document.fonts.ready); await wait(150);
  const box = await page.locator('div').boundingBox();
  await page.screenshot({ path: f, omitBackground: true, clip: { x: 0, y: 0, width: 886, height: Math.ceil(box.y + box.height + 20) } });
  await ctx.close();
}

(async () => {
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { console.error('需要 ffmpeg'); process.exit(1); }
  const srv = await S.serve(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  try {
    for (const lang of langs) {
      const plan = L[lang].preview; if (!plan) { console.error('listing.json 沒有', lang, 'preview'); continue; }
      let M = null; for (let k = 0; k < 3 && !(M && M.ev.fire && M.ev.drop && M.ev.w3); k++) { M = await meteor(browser, base, lang); if (!M.ev.fire) console.error('  meteor retry', JSON.stringify(M.ev)); }
      const clips = { meteor: [M.file, M.ev.w3 + 2, M.aud], drop: [M.file, M.ev.drop - 0.6, M.aud], boss: [M.file, M.ev.fire - 2.5, M.aud] };
      for (const [k, fn] of [['memo', memo], ['bomb', bomb], ['versus', versus], ['map', map], ['pet', pet]]) { const x = await fn(browser, base, lang); clips[k] = [x.file, x.ev.start, x.aud]; }
      const parts = [];
      for (const [i, [k, text]] of plan.entries()) {
        const [file, ss0, aud] = clips[k], ss = Math.max(0, ss0), d = SEC[k], cap = path.join(tmp, `${lang}-${i}.png`), outp = path.join(tmp, `${lang}-${i}.mp4`);
        await capPng(browser, base, lang, text, cap);
        // 聲音：錄音比錄影晚 off 秒開始，畫面的第 ss 秒＝錄音的第 ss − off 秒（還沒開始錄就補靜音）；頭尾淡入淡出，段落接起來才不會「啪」一聲
        const ain = aud ? ['-i', aud.file] : ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000'];
        const af = aud ? `[2:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(Math.max(0, aud.off - ss) * 1000)}:all=1,atrim=start=${Math.max(0, ss - aud.off)}:duration=${d},asetpts=PTS-STARTPTS,apad,atrim=0:${d},afade=t=in:d=0.08,afade=t=out:st=${d - 0.15}:d=0.15[a]` : `[2:a]atrim=0:${d}[a]`;
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(ss), '-t', String(d), '-i', file, '-i', cap, ...ain,
          '-filter_complex', `[0:v]scale=886:1920,fps=30,setsar=1[v];[v][1:v]overlay=0:H-h-CAPY[vo];${af}`.replace('CAPY', CAP_BOTTOM), '-map', '[vo]', '-map', '[a]',
          '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-t', String(d), outp.replace('.mp4', '.mov')]);
        const outp2 = outp.replace('.mp4', '.mov');
        parts.push(outp2);
      }
      // 一整條音樂：主選單的搖籃曲（遊戲中的曲子有低音鼓，Apple 預覽影片聽起來太吵），錄 total + 3 秒
      const total = plan.reduce((a, [k]) => a + SEC[k], 0);
      const br = await rec(browser, base, lang, 'bed', true); await br.page.mouse.click(DEV.w / 2, 30); const bs = br.t() + 1; await wait((total + 3) * 1000);
      const bed = (await done(br)).aud; if (!bed) console.error('  沒錄到音樂', lang);
      const mix = bed ? ['-i', bed.file, '-filter_complex', `[1:a]aresample=48000,aformat=channel_layouts=stereo,atrim=start=${Math.max(0, bs - bed.off)}:duration=${total},asetpts=PTS-STARTPTS,afade=t=in:d=0.3,afade=t=out:st=${total - 1.5}:d=1.5[m];[0:a][m]amix=inputs=2:normalize=0:duration=first,loudnorm=I=-16:TP=-1.5[a]`, '-map', '0:v', '-map', '[a]'] : ['-af', 'loudnorm=I=-16:TP=-1.5'];
      const list = path.join(tmp, `${lang}.txt`); fs.writeFileSync(list, parts.map(p => `file '${p}'`).join('\n'));
      const dir = path.join(root, 'store', 'preview', lang); fs.mkdirSync(dir, { recursive: true });
      const out = path.join(dir, 'preview-886x1920.mp4');
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, ...mix,
        '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-b:v', '11M', '-maxrate', '12M', '-bufsize', '24M', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', out]);
      console.log(lang, out, JSON.stringify(M.ev));
    }
  } finally { await browser.close(); srv.close(); }
})();
