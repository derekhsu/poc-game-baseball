// playtest/queue.mjs
// 比賽名額、排隊與每日用量保護：以真實滑鼠操作首頁與結果畫面。約 1 分鐘。
// 自己啟動 wrangler（只開 1 個名額、逾時很短、每日額度很小），不需要先跑 npm run dev。
//   node playtest/queue.mjs
// 截圖：排隊中、輪到你了、再來一局排隊中、每日上限，各有 1024x600 與 800x600。

import * as K from './lib.mjs';
import { startWrangler } from '../cloudflare/test/helpers/wrangler.js';

const { sleep, check } = K;
const options = K.readOptions();
const SIZES = [[1024, 600], [800, 600]];
const OFFER_SEC = 8;
const VARS = { MAX_ROOMS: 1, QUEUE_OFFER_SEC: OFFER_SEC, HEARTBEAT_MS: 1000, DAILY_REQUEST_LIMIT: 1500, ROOM_LIST_PUSH_MS: 200 };
const PITCH = { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 };
const OUT_SWING = { type: 'swing:attempt', timing: 1, directionX: 0, directionY: 0.2, power: 0 }; // 固定是內野滾地出局

const server = await startWrangler('dev', { env: VARS });
const url = `http://localhost:${server.port}/`;
const browser = await K.launch(options);

/** 兩種視窗大小各一張，順便檢查大廳或結果畫面放得下 */
async function shots(page, name) {
  for (const [width, height] of SIZES) {
    await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
    check(await K.fitsWindow(page), `${name}：${width}x${height} 放得下`);
    await page.shot(`${name}-${width}x${height}`);
  }
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: options.W, height: options.H, deviceScaleFactor: 1, mobile: false });
}

const status = (page) => page.ev(`document.querySelector('[data-testid="queue-status"]')?.textContent ?? null`);
const waitStatus = (page, text) =>
  page.until(`document.querySelector('[data-testid="queue-status"]')?.textContent.includes(${JSON.stringify(text)})`);
/** 按鈕過了剛出現的保護時間 */
const waitEnabled = (page, label) =>
  page.until(`[...document.querySelectorAll('button')].some((b) => b.textContent.includes(${JSON.stringify(label)}) && !b.disabled)`);
const pressWhenReady = async (page, label) => {
  await waitEnabled(page, label);
  await page.press(label);
};

async function openLobby(name) {
  const page = await browser.open(name, { url });
  await page.has('球員模型已載入', 60000);
  await page.has('已連上伺服器');
  return page;
}

/** 直接送訊息打完一場：打者每球都打成內野出局 */
async function playOut(first, second) {
  let [pitcher, batter] = [first, second];
  const overs = await first.count('game:over');
  for (let i = 0; i < 10 && (await first.count('game:over')) === overs; i += 1) {
    const results = await first.count('hit:result');
    const switches = await first.count('inning:switch');
    const incoming = await batter.count('pitch:incoming');
    await pitcher.send(PITCH);
    await batter.waitCount('pitch:incoming', incoming);
    await batter.send(OUT_SWING);
    await first.waitCount('hit:result', results);
    await sleep(100);
    if ((await first.count('inning:switch')) > switches) [pitcher, batter] = [batter, pitcher];
  }
}

/** 用開了就關的連線把用量往上推，直到 reached(連線被拒絕的原因, 建立房間的錯誤) 回傳 true */
async function pushUsage(reached) {
  const connect = () => new Promise((done) => {
    const ws = new WebSocket(`ws://localhost:${server.port}/ws`);
    const result = { ws };
    ws.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'heartbeat') done(result);
      else result.reply?.(message);
    };
    ws.onclose = ({ reason }) => {
      done({ ...result, closed: reason });
      result.reply?.({ error: reason });
    };
  });
  for (let i = 0; i < 1000; i += 1) {
    const probe = await connect();
    const stop = !probe.closed && i % 10 === 0 && (await new Promise((done) => {
      probe.reply = (message) => (message.type === 'room:error' || message.error) && done(message.error);
      probe.ws.send(JSON.stringify({ type: 'room:create' }));
    }));
    probe.ws.close();
    if (reached(probe.closed, stop)) return true;
  }
  return false;
}

await K.run(async () => {
  // ---- 滿了排隊、順位變動、取消 ----
  const a = await openLobby('a');
  await a.press('建立房間');
  await a.has('房間代碼：');
  await a.press('公開房間');
  await a.has('已顯示在首頁');

  const b = await openLobby('b');
  await b.press('建立房間');
  await waitStatus(b, '下一個就是你');
  const c = await openLobby('c');
  await c.press('建立房間');
  await waitStatus(c, '前面還有 1 組');
  check(true, '沒有名額時排隊，依序顯示前面幾組');
  await c.has('直接加入不必排隊');
  await waitEnabled(c, '取消排隊');
  await shots(c, '排隊中');

  await pressWhenReady(b, '取消排隊');
  await waitStatus(c, '下一個就是你');
  check((await status(b)) === null, '取消後回到「建立房間」按鈕，後面的人往前');

  // ---- 排隊中加入公開房間 ----
  await K.joinPublic(c, 0);
  for (const page of [a, c]) await K.waitPlaying(page);
  check(true, '排隊中加入公開房間，不必排隊就開賽');

  // ---- 打完後輪到、逾時換人、開始 ----
  await b.press('建立房間');
  await waitStatus(b, '下一個就是你');
  const d = await openLobby('d');
  await d.press('建立房間');
  await waitStatus(d, '前面還有 1 組');

  await playOut(a, c);
  await waitStatus(b, '輪到你了');
  await waitStatus(d, '下一個就是你');
  await waitEnabled(b, '開始');
  await shots(b, '輪到你了');
  await b.has('太久沒有按「開始」', (OFFER_SEC + 5) * 1000);
  check(true, '逾時移出排隊並說明');
  await waitStatus(d, '輪到你了');
  await pressWhenReady(d, '開始');
  await d.has('房間代碼：');
  check(true, '換下一組，按「開始」後建立房間');

  // ---- 再來一局排隊後自動開始 ----
  for (const page of [a, c]) await page.has('再來一局', 60000);
  await a.press('再來一局');
  await c.press('再來一局');
  for (const page of [a, c]) await page.has('下一個就是你們，輪到會自動開始');
  await shots(a, '再來一局排隊中');
  await b.press('建立房間');
  await waitStatus(b, '前面還有 1 組');
  await d.close(); // 房主離開，名額空出來
  for (const page of [a, c]) await K.waitPlaying(page);
  await waitStatus(b, '下一個就是你');
  check(true, '輪到打完的房間時直接開始');

  // ---- 每日上限第一段：不開新比賽，清空隊伍 ----
  check(await pushUsage((closed, error) => error === 'daily_limit'), '推到第一段');
  await b.has('今天的名額已滿');
  check((await status(b)) === null, '第一段：隊伍清空並說明');
  await b.press('建立房間');
  await sleep(500);
  check((await b.count('room:error')) > 0 && (await b.text()).includes('重新開放'), '第一段：建立房間被拒絕');
  await shots(b, '每日上限-不開新比賽');

  // ---- 第二段：關閉沒在比賽的連線，比賽照常 ----
  check(await pushUsage((closed) => closed === 'daily_limit'), '推到第二段');
  await b.has('再試一次');
  await shots(b, '每日上限-連線關閉');
  const sockets = await b.ev('__socks.length');
  await sleep(3000);
  check((await b.ev('__socks.length')) === sockets, '第二段：大廳的連線關閉後不自動重試');
  for (const page of [a, c]) check(await page.ev('__socks.at(-1).readyState === 1'), `${page.name} 比賽中的連線保留`);
  for (const page of [a, b, c]) {
    const errors = await page.ev('__errs');
    check(errors.length === 0, `${page.name} console ${errors.slice(0, 3).join(' / ') || '乾淨'}`);
  }
}, async () => {
  await browser.close();
  await server.stop();
});
