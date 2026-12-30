// 占用名額的限制與同一位址的上限：關閉前的預告、取消與關閉。約 1 分半。
// 自己啟動 wrangler（只開 1 個名額、逾時很短、同一位址 4 條連線），不需要先跑 npm run dev。
//   node playtest/limits.mjs
// 截圖：等待畫面與比賽畫面的預告、關閉後的首頁、連線太多，各有 1024x600 與 800x600。

import * as K from './lib.mjs';
import { startWrangler } from '../cloudflare/test/helpers/wrangler.js';

const { sleep, check } = K;
const options = K.readOptions();
const SIZES = [[1024, 600], [800, 600]];
const VARS = {
  MAX_ROOMS: 1, HEARTBEAT_MS: 1000, ROOM_LIST_PUSH_MS: 200, MAX_CONNECTIONS_PER_ADDRESS: 4,
  WAITING_LIMIT_SEC: 6, CLOSING_NOTICE_SEC: 8, IDLE_LIMIT_SEC: 16, IDLE_NOTICE_SEC: 10,
};

const server = await startWrangler('dev', { env: VARS });
const url = `http://localhost:${server.port}/`;
const browser = await K.launch(options);
const sockets = [];

const NOTICE = `document.querySelector('[data-testid="closing-notice"]')`;
const notice = (page) => page.ev(`${NOTICE}?.textContent ?? null`);
const waitNotice = (page, text) => page.until(`${NOTICE}?.textContent.includes(${JSON.stringify(text)})`, 30000);
const waitNoNotice = (page) => page.until(`!${NOTICE}`);

async function shots(page, name, inspect) {
  for (const [width, height] of SIZES) {
    await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
    check(await K.fitsWindow(page), `${name}：${width}x${height} 放得下`);
    await inspect?.(`${name}：${width}x${height}`);
    await page.shot(`${name}-${width}x${height}`);
  }
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: options.W, height: options.H, deviceScaleFactor: 1, mobile: false });
}

/** 比賽畫面的預告要在記分板下方、可選落點的範圍上方，而且不攔游標 */
const clearOfPlay = (page) => async (label) => {
  const [top, bottom, board, events] = await page.ev(`(() => {
    const el = ${NOTICE};
    const r = el.getBoundingClientRect();
    return [r.top, r.bottom, document.querySelector('[data-testid="scoreboard"]').getBoundingClientRect().bottom, getComputedStyle(el).pointerEvents];
  })()`);
  const [, zoneTop] = await K.toScreen(page, 0, 1.6);
  check(top >= board && bottom <= zoneTop && events === 'none', `${label}：預告不擋記分板與瞄準（${Math.round(board)} ≤ ${Math.round(top)}–${Math.round(bottom)} ≤ ${Math.round(zoneTop)}）`);
};

async function openLobby(name) {
  const page = await browser.open(name, { url });
  await page.has('球員模型已載入', 60000);
  await page.has('已連上伺服器');
  return page;
}

/** 只回心跳的連線，模擬別的分頁或一直載入不完的對手 */
async function rawSocket() {
  const ws = new WebSocket(`ws://localhost:${server.port}/ws`);
  const received = [];
  sockets.push(ws);
  await new Promise((done, reject) => {
    ws.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      received.push(message);
      if (message.type === 'heartbeat') {
        ws.send(JSON.stringify({ type: 'heartbeat' }));
        done();
      }
    };
    ws.onclose = ({ reason }) => reject(new Error(`連線被關閉：${reason}`));
  });
  return { ws, received };
}

const clearScreen = async (page, label) => {
  const [hasCanvas, hasBanner, hasNotice, title] = await page.ev(`[
    !!document.querySelector('#game-canvas canvas'), !!document.querySelector('[data-testid="result-banner"]'), !!${NOTICE}, document.title,
  ]`);
  check(!hasCanvas && !hasBanner && !hasNotice && !title.includes('！'), `${label}：回到首頁，沒有留下球場、大字、預告與分頁標題`);
};

await K.run(async () => {
  // ---- 等對手太久：預告、取消、關閉 ----
  const a = await openLobby('a');
  await a.press('建立房間');
  await a.has('房間代碼：');
  await sleep(7000);
  check((await notice(a)) === null, '沒有人排隊時不預告');
  const b = await openLobby('b');
  await b.press('建立房間');
  await b.has('下一個就是你');
  await waitNotice(a, '秒後關閉這個房間');
  check(true, '超過上限而且有人排隊：預告');
  await shots(a, '預告-等待畫面');
  await b.until(`[...document.querySelectorAll('button')].some((e) => e.textContent.includes('取消排隊') && !e.disabled)`);
  await b.press('取消排隊');
  await waitNoNotice(a);
  await a.has('等待對手加入');
  check(true, '隊伍空了就取消預告');

  await b.press('建立房間');
  await waitNotice(a, '秒後關閉這個房間');
  await a.has('房間等太久沒有對手', 20000);
  await clearScreen(a, '等太久關閉');
  await shots(a, '關閉後首頁-等太久');
  await b.has('輪到你了');
  await b.until(`[...document.querySelectorAll('button')].some((e) => e.textContent.includes('開始') && !e.disabled)`);
  await b.press('開始');
  await b.has('房間代碼：');
  check(true, '名額給排隊的人');

  // ---- 比賽沒有進展：投手不投 ----
  const room = (await b.text()).match(/房間代碼：[\s|]*([A-Z0-9_-]{6})/)[1];
  await K.joinRoom(a, url, room);
  for (const page of [a, b]) await K.waitPlaying(page);
  for (const page of [a, b]) await waitNotice(page, '秒後結束');
  check(true, '投手不投：雙方看到預告');
  await shots(b, '預告-比賽投手', clearOfPlay(b));
  await shots(a, '預告-比賽打者', clearOfPlay(a));
  await K.pitch(b);
  for (const page of [a, b]) await waitNoNotice(page);
  check(true, '投出後預告取消');

  for (const page of [a, b]) await waitNotice(page, '秒後結束');
  for (const page of [a, b]) await page.has('比賽太久沒有進展，已經結束', 20000);
  for (const page of [a, b]) await clearScreen(page, `${page.name} 沒有進展結束`);
  await shots(a, '關閉後首頁-沒有進展');

  // ---- 載入中的一方不載入 ----
  await a.until(`[...document.querySelectorAll('button')].some((e) => e.textContent.includes('建立房間') && !e.disabled)`);
  await a.press('建立房間');
  await a.has('房間代碼：');
  const code = (await a.text()).match(/房間代碼：[\s|]*([A-Z0-9_-]{6})/)[1];
  const slow = await rawSocket();
  slow.ws.send(JSON.stringify({ type: 'room:join', roomId: code }));
  await waitNotice(a, '秒後結束');
  await shots(a, '預告-準備畫面');
  await a.has('比賽太久沒有進展，已經結束', 20000);
  check(slow.received.some((m) => m.type === 'room:closed' && m.reason === 'idle'), '一直沒載入完：雙方都回到首頁');
  slow.ws.close();

  // ---- 同一位址的上限（目前開著 a、b 兩條） ----
  await sleep(500);
  const extra = [await rawSocket(), await rawSocket()];
  const c = await browser.open('c', { url });
  await c.has('同一個網路的連線太多', 30000);
  check(true, '超過上限：說明原因');
  await shots(c, '連線太多');
  const watcher = await browser.open('超過上限的觀眾', { url: `${url}?watch=anything` });
  await watcher.has('同一個網路的連線太多', 30000);
  check(true, '超過上限時開觀戰連結：觀戰頁面說明原因');
  await shots(watcher, '連線太多-觀戰');
  await watcher.close();
  extra[0].ws.close();
  await sleep(500);
  await c.press('立即重試');
  await c.has('已連上伺服器');
  check(true, '有分頁離線後可以再連上');

  for (const page of [a, b, c]) {
    const errors = await page.ev('__errs');
    check(errors.length === 0, `${page.name} console ${errors.slice(0, 3).join(' / ') || '乾淨'}`);
  }
}, async () => {
  for (const ws of sockets) ws.close();
  await browser.close();
  await server.stop();
});
