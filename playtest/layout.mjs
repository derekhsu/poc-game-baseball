// playtest/layout.mjs
// 版面檢查：各階段的面板、人數、大字與記分板不可互相遮住，也不可超出視窗。
//   node playtest/layout.mjs --size 1024x600
//   node playtest/layout.mjs --size 1440x900
//   node playtest/layout.mjs --names            兩位玩家都取 12 個全形字的暱稱

import * as K from './lib.mjs';

const { sleep, now, check } = K;
const options = K.readOptions({ names: { type: 'boolean', default: false } });
const [hostName, guestName] = options.names ? K.FULL_NAMES : [];
const { url, W, H } = options;

// 各元件與好球框在畫面上的範圍 [左, 上, 右, 下]，沒有顯示的為 null。球場鏡頭中看不到好球框，不檢查
const RECTS = `(() => {
  const rect = (el) => {
    const r = el?.getBoundingClientRect();
    return r?.width ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null;
  };
  const byId = (id) => rect(document.querySelector('[data-testid="' + id + '"]'));
  return {
    count: byId('spectator-count'),
    bar: byId('spectator-bar'),
    banner: byId('result-banner'),
    panel: byId('pitch-panel'),
    hitBox: byId('hit-box'),
    board: rect(document.getElementById('game-canvas')?.children[1]),
  };
})()`;
const NAMES = {
  count: '觀戰人數', bar: '觀戰操作列', banner: '大字', panel: '投球面板', hitBox: '打擊框', board: '記分板', zone: '好球框',
};
const PAIRS = [
  ...['zone', 'panel', 'banner', 'hitBox', 'board', 'bar'].map((other) => ['count', other]),
  ...['zone', 'panel', 'banner', 'hitBox', 'board'].map((other) => ['bar', other]),
  ['panel', 'zone'],
  ['banner', 'board'],
];
const overlaps = (a, b) => a && b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

async function readZone(page, fieldView) {
  if (fieldView) return null;
  const [a, b] = [await K.toScreen(page, -1, -1), await K.toScreen(page, 1, 1)];
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])].map(Math.round);
}

async function checkLayout(page, stage, { fieldView = false } = {}) {
  const rects = { ...(await page.ev(RECTS)), zone: await readZone(page, fieldView) };
  const problems = PAIRS.filter(([a, b]) => overlaps(rects[a], rects[b])).map(([a, b]) => `${NAMES[a]}與${NAMES[b]}重疊`);
  for (const [key, r] of Object.entries(rects)) {
    if (!r || key === 'zone' || key === 'hitBox') continue; // 打擊框跟著游標，可以超出視窗
    if (r[0] < 0 || r[1] < 0 || r[2] > W || r[3] > H) problems.push(`${NAMES[key]}超出視窗`);
  }
  check(!problems.length, `${W}x${H} ${stage}－${page.name} ${problems.join('、') || '沒有遮擋'}`);
  if (problems.length) console.log('       ', JSON.stringify(rects));
  await page.shot(`${W}-${stage}-${page.name}`);
}

const browser = await K.launch(options);
await K.run(async () => {
  const host = await browser.open('投手');
  const guest = await browser.open('打者');
  const { room, watchUrl } = await K.createRoom(host, url, { spectate: true, isPublic: true, name: hostName });
  check(await K.fitsWindow(host), `${W}x${H} 等待畫面沒有超出視窗`);
  await host.shot(`${W}-waiting`);

  const watchers = [];
  for (const name of ['觀戰轉播', '觀戰打者後方']) {
    const watcher = await browser.open(name, { url: watchUrl });
    await watcher.has('還沒開始', 60000);
    watchers.push(watcher);
  }
  await K.joinRoom(guest, url, room, { name: guestName });
  const pages = [host, guest, ...watchers];
  for (const page of pages) await K.waitPlaying(page);
  await watchers[1].press('切換到打者後方');
  await sleep(1000);
  for (const page of pages) await checkLayout(page, '等投球');

  await host.click(...(await K.toScreen(host, 0.4, 0.4)));
  await host.has('重選落點');
  await sleep(400);
  await checkLayout(host, '選球種');
  await host.press('重選落點');
  await sleep(400);

  // 一球不揮、一球打出去
  for (const swing of [null, {}]) {
    const since = now();
    const before = await host.count('hit:result');
    await K.pitch(host);
    if (swing) {
      await K.swing(guest, since, swing);
    } else {
      await K.waitIncoming(guest, since);
      await sleep(600);
      for (const page of pages) await checkLayout(page, '球飛行中');
    }
    await host.waitCount('hit:result', before);
    for (const page of pages) await K.waitResultShown(page);
    const result = (await host.received('hit:result')).at(-1);
    const { play } = result;
    if (swing) check(play, '準時揮棒，球有飛出去');
    await Promise.all(pages.map((page) => checkLayout(page, swing ? '擊球大字' : '好球大字', { fieldView: Boolean(play) })));
    for (const page of pages) await K.waitResultDone(page, { play: false }); // 大字已經出現過，只等它消失
  }
}, browser.close);
