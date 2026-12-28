// 對手離開時保留房間，以及打完後再來一局。約 1 分 40 秒。
//   node playtest/rematch.mjs                  全部
//   node playtest/rematch.mjs --part keep      第一球前對手離開：房主回到等待、首頁重新列出、下一人加入
//   node playtest/rematch.mjs --part ends      打完後：再來一局、對手離開、最後一球停留中離開
// keep 的房主經過代理，網頁與 WebSocket 必須是同一個連接埠。測試對象不可有其他公開房間。
// 為了省時間，湊局數的球由投手的頁面直接送出，打者的頁面照常自己回應；關鍵步驟仍以真實滑鼠操作。

import * as K from './lib.mjs';

const { check, sleep } = K;
const options = K.readOptions({ part: { type: 'string' }, proxy: { type: 'string', default: '8297' } });
const { url } = options;
const LIST = `document.querySelector('[data-testid="public-rooms"]')`;
const REMATCH = `[...document.querySelectorAll('button')].find((b) => b.textContent === '再來一局')`;
const STATUS = `document.querySelector('[data-testid="rematch-status"]')?.textContent`;
// 好球帶中央的好球，與偏出很多的壞球
const throwPitch = (page, targetX = 0) =>
  page.send({ type: 'pitch:throw', pitchType: 'fastball', targetX, targetY: 0, speed: 1 });

const positions = (page) =>
  page.ev(`JSON.stringify([...document.querySelectorAll('button, label, code')].map((el) => Math.round(el.getBoundingClientRect().top)))`);
const untilStatus = (page, text) => page.until(`${STATUS} === ${JSON.stringify(text)}`);
const canRematch = (page) => page.ev(`!${REMATCH}.disabled`);

async function checkQuiet(page) {
  const errors = await page.ev('__errs');
  check(!errors.length, `${page.name} console ${errors.slice(0, 3).join(' / ') || '乾淨'}`);
  const alerts = await page.ev('__alerts');
  check(!alerts.length, `${page.name} 沒有跳出提示 ${alerts.join(' / ')}`);
}

async function openLobby(browser, name) {
  const page = await browser.open(name, { url });
  await page.has('球員模型已載入', 60000);
  await page.until(`${LIST} && __recv.some((m) => m[1].type === 'room:list')`);
  return page;
}

// ---- 第一球前對手離開 ----

async function testKeep(browser) {
  const proxy = await K.startProxy(Number(options.proxy), Number(new URL(url).port || 80));
  try {
    const host = await browser.open('房主');
    await K.createRoom(host, `http://localhost:${options.proxy}/`, { isPublic: true, spectate: true });
    const watcher = await browser.open('觀眾', { url: await host.ev(`[...document.querySelectorAll('code')].at(-1).textContent`) });
    await watcher.has('還沒開始', 60000);
    await host.has('1 人等待觀看');
    const before = await positions(host);

    const first = await openLobby(browser, '第一位');
    await first.until(`${LIST}.querySelectorAll('li').length === 1`);
    await K.joinPublic(first, 0);
    for (const page of [host, first, watcher]) await K.waitPlaying(page);

    // 房主瞄準到一半，對手離開；房主還沒收到通知就投出去
    await host.has('移動滑鼠瞄準', 30000);
    await sleep(300);
    await host.click(...(await K.toScreen(host, 0, 0)));
    await host.has('重選落點');
    await sleep(150);
    const button = await host.ev(`(() => {
      const r = document.querySelector('[data-testid="pitch-panel"] button').getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    })()`);
    await host.click(...button);
    await sleep(380);
    const panel = await host.ev(`(() => {
      const r = document.querySelector('[data-testid="pitch-panel"]').getBoundingClientRect();
      return [r.x + r.width / 2, r.y + 14];
    })()`);
    proxy.setDelay(1000);
    await first.close();
    await sleep(100);
    await host.click(...panel);
    await host.has('對手離開了，繼續等待', 10000);
    proxy.setDelay(0);
    check((await host.sent('pitch:throw')).length === 1, '房主在收到通知前投出了一球');
    check((await host.count('pitch:confirmed')) === 0, '伺服器忽略那一球');
    const text = await host.text();
    check(text.includes('已顯示在首頁') && text.includes('給觀眾的觀戰連結'), '公開與觀戰的開關維持開啟');
    check((await positions(host)) === before, '提示出現後按鈕與連結的位置不變');
    check(await K.fitsWindow(host), '等待畫面放得下');
    await host.shot('waiting-after-left');
    await watcher.has('還沒開始');
    check(true, '觀眾留下，回到等待畫面');

    const second = await openLobby(browser, '第二位');
    await second.until(`${LIST}.querySelectorAll('li').length === 1`);
    check((await second.text()).includes('剛開始等'), '首頁重新列出，等待時間重新起算');
    await K.joinPublic(second, 0);
    for (const page of [host, second, watcher]) await K.waitPlaying(page);
    check((await watcher.ev('__socks.length')) === 1, '下一位加入後，觀眾用同一條連線接著看');
    const since = K.now();
    await K.pitch(host);
    await K.swing(second, since);
    for (const page of [host, second]) await page.waitCount('hit:result', 0);
    check(true, '下一位加入後可以正常投打');
    await sleep(500);
    check((await host.sent('pitch:throw')).length === 2 && (await host.count('pitch:confirmed')) === 1, '沒有卡在上一球的等待判定');
    for (const page of [host, second, watcher]) await checkQuiet(page);
    for (const page of [host, second, watcher]) await page.close();
  } finally {
    proxy.stop();
  }
}

// ---- 打完後 ----

async function startMatch(browser, label, roomOptions) {
  const host = await browser.open(`${label}房主`);
  const guest = await browser.open(`${label}對手`);
  const created = await K.createRoom(host, url, roomOptions);
  await K.joinRoom(guest, url, created.room);
  for (const page of [host, guest]) await K.waitPlaying(page);
  return { host, guest, ...created };
}

// 上半局先投四個壞球讓藍隊得 1 分，之後都是好球。stopBefore 可在最後一球前停下
async function playOut({ host, guest }, { stopBeforeLast = false } = {}) {
  const total = 22;
  for (let i = 0; i < total - (stopBeforeLast ? 1 : 0); i += 1) {
    const pitcher = i < 13 ? host : guest;
    const before = await pitcher.count('hit:result');
    await throwPitch(pitcher, i < 4 ? 1.5 : 0);
    await pitcher.waitCount('hit:result', before);
  }
}

async function testRematch(browser) {
  const match = await startMatch(browser, '甲', { isPublic: true, spectate: true });
  const { host, guest, watchUrl } = match;
  const watcher = await browser.open('觀眾', { url: watchUrl });
  await watcher.until(`!!document.querySelector('[data-testid="spectator-bar"]')`, 60000);
  await playOut(match);
  for (const page of [host, guest, watcher]) await page.until(`!!document.querySelector('h1')`);
  for (const page of [host, guest]) await page.has('再來一局');
  await watcher.until('__socks.every((s) => s.readyState === 3)');
  check(await canRematch(host) && (await canRematch(guest)), '兩人的「再來一局」可以按');

  const lobby = await openLobby(browser, '首頁訪客');
  check((await lobby.text()).includes('目前沒有公開房間'), '打完的比賽不列在首頁');

  const place = await host.ev(`JSON.stringify(${REMATCH}.getBoundingClientRect())`);
  await guest.front();
  await guest.press('再來一局');
  await untilStatus(guest, '等待對手回應...');
  check(!(await canRematch(guest)), '按下後顯示等待對手，不能重複按');
  await guest.shot('result-waiting');
  await untilStatus(host, '對手想再來一局');
  check((await host.ev(`JSON.stringify(${REMATCH}.getBoundingClientRect())`)) === place, '說明出現後按鈕位置不變');
  await host.shot('result-invited');
  await host.press('再來一局');
  for (const page of [host, guest]) await K.waitPlaying(page);
  for (const page of [host, guest]) {
    const seat = page === host ? 'host' : 'guest';
    await page.until(`!!document.getElementById('game-canvas')`);
    const board = await K.readBoard(page, seat);
    check(/紅隊 0 藍隊 0/.test(board), `${page.name} 新的一場比分歸零：${board}`);
  }
  await lobby.until(`${LIST}.innerText.includes('比賽中')`, 10000);
  check(true, '首頁重新列為比賽中');
  await watcher.go(watchUrl);
  await watcher.until(`!!document.querySelector('[data-testid="spectator-bar"]')`, 60000);
  check(true, '同一個觀戰連結看得到再來的那一場');

  // 房主先投
  for (let i = 0; i < 2; i += 1) {
    const before = await host.count('hit:result');
    const since = K.now();
    await K.pitch(host);
    await K.swing(guest, since);
    await host.waitCount('hit:result', before);
    await K.waitResultDone(host, (await host.received('hit:result')).at(-1));
  }
  check(true, '再來一局後以滑鼠投打兩球');
  for (const page of [host, guest]) await checkQuiet(page);
}

async function testLeaveAfterEnd(browser) {
  const match = await startMatch(browser, '乙');
  const { host, guest } = match;
  await playOut(match);
  for (const page of [host, guest]) await page.has('再來一局');
  await guest.front();
  await guest.press('再來一局');
  await untilStatus(host, '對手想再來一局');
  // 對手的連線中斷（不是他主動關閉）：他自己不能再按，也不會一直等
  await guest.ev('__ws.close()');
  await untilStatus(guest, '與伺服器的連線已中斷');
  check(!(await canRematch(guest)), '自己斷線：不能按「再來一局」，不停在等待');
  await untilStatus(host, '對手已離開');
  await sleep(1500);
  check(!(await canRematch(host)) && (await host.text()).includes('你輸了'), '對手離開：留在結果畫面，不能再來一局');
  check((await untilStatus(guest, '與伺服器的連線已中斷').then(() => true, () => false)), '重新連上後仍是不能按');
  await host.shot('result-left');
  for (const page of [host, guest]) await checkQuiet(page);
  await host.press('回首頁');
  await host.has('建立房間');
}

async function testLeaveDuringHold(browser) {
  const match = await startMatch(browser, '丙');
  const { host, guest } = match;
  await playOut(match, { stopBeforeLast: true });
  const before = await host.count('hit:result');
  await throwPitch(guest);
  await host.waitCount('game:over', 0);
  await guest.close();
  await host.until(`__recv.some((m) => m[1].type === 'opponent:disconnected')`);
  check((await host.count('hit:result')) > before && (await host.exists('result-banner')), '對手在最後一球的大字停留中離開');
  await host.has('再來一局', 10000);
  await untilStatus(host, '對手已離開');
  check(!(await canRematch(host)) && (await host.text()).includes('你輸了'), '另一方仍看到結果');
  await checkQuiet(host);
}

let browser;
await K.run(
  async () => {
    if (options.part && !['keep', 'ends'].includes(options.part)) throw new Error('--part 只能是 keep、ends');
    browser = await K.launch(options);
    if (options.part !== 'ends') {
      console.log('== keep');
      await testKeep(browser);
    }
    if (options.part !== 'keep') {
      console.log('== ends');
      // 三場平行，省下重複打完整場的時間
      await Promise.all([testRematch(browser), testLeaveAfterEnd(browser), testLeaveDuringHold(browser)]);
    }
  },
  () => browser?.close(),
);
