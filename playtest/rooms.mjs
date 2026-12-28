// playtest/rooms.mjs
// 首頁的公開房間，以及房主不在分頁時的標題提醒。約 1 分半。
//   node playtest/rooms.mjs                  全部
//   node playtest/rooms.mjs --part basic     沒有房間、很多房間、加入、被搶先、觀戰，以及放不放得下
//   node playtest/rooms.mjs --part update    列表更新或出現提示時，按下去的仍是原本那一間；回應前不能再按
//   node playtest/rooms.mjs --part title     房主的分頁在背景時有人加入
// 測試對象不可有其他公開房間，所以要用自己啟動的伺服器。update 會經過代理，網頁與 WebSocket 必須是同一個連接埠。

import * as K from './lib.mjs';

const { check, sleep } = K;
const options = K.readOptions({ part: { type: 'string' }, proxy: { type: 'string', default: '8299' } });
const { url } = options;
const LIST = `document.querySelector('[data-testid="public-rooms"]')`;
const PUSH_MS = 2000; // server/config.js 的 ROOM_LIST_PUSH_MS
const rows = (page) => page.ev(`[...(${LIST}?.querySelectorAll('li') ?? [])].map((li) => li.innerText.replace(/\\s+/g, ' '))`);
const untilRows = (page, count) => page.until(`${LIST}?.querySelectorAll('li').length === ${count}`);
const latestList = async (page) => (await page.received('room:list')).at(-1);

// ---- 不開網頁的玩家 ----

const sockets = new Set();
let wsUrl; // 由網頁的連線取得
function connect() {
  const ws = new WebSocket(wsUrl);
  const client = { log: [], send: (type, payload) => ws.send(JSON.stringify({ type, ...payload })), close: () => ws.close() };
  client.wait = async (type) => {
    for (let i = 0; i < 500; i += 1) {
      const found = client.log.find((m) => m.type === type);
      if (found) return found;
      await sleep(10);
    }
    throw new Error(`沒有網頁的玩家沒收到 ${type}`);
  };
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === 'heartbeat') ws.send(data);
    client.log.push(message);
  };
  sockets.add(ws);
  return client;
}
async function openRoom({ isPublic = true } = {}) {
  const host = connect();
  await host.wait('heartbeat');
  host.send('room:create');
  host.roomId = (await host.wait('room:created')).roomId;
  if (isPublic) {
    host.send('room:set_public', { enabled: true });
    await host.wait('room:public');
  }
  return host;
}
async function joinByCode(roomId) {
  const guest = connect();
  await guest.wait('heartbeat');
  guest.send('room:join', { roomId });
  await guest.wait('room:loading');
  return guest;
}

/** 公開而且開放觀戰、已經開賽的房間 */
async function openLiveRoom() {
  const host = await openRoom();
  host.send('room:set_spectating', { enabled: true });
  await host.wait('room:spectating');
  const guest = await joinByCode(host.roomId);
  return [host, guest];
}

async function openLobby(browser, name, to = url) {
  const page = await browser.open(name, { url: to });
  await page.has('球員模型已載入', 60000);
  await page.until(`${LIST} && __recv.some((m) => m[1].type === 'room:list')`);
  wsUrl ??= await page.ev('__ws.url');
  return page;
}

async function checkConsole(page) {
  const errors = await page.ev('__errs');
  check(!errors.length, `${page.name} console ${errors.slice(0, 3).join(' / ') || '乾淨'}`);
}

// ---- 檢查 ----

async function testBasic(browser) {
  const visitor = await openLobby(browser, '訪客');
  await visitor.has('目前沒有公開房間');
  check(await K.fitsWindow(visitor), '沒有房間的首頁放得下');
  await visitor.shot('lobby-empty');

  const host = await browser.open('房主');
  await K.createRoom(host, url, { spectate: true, isPublic: true });
  check(await K.fitsWindow(host), '兩個開關都開啟的等待畫面放得下');
  await host.shot('waiting');
  await untilRows(visitor, 1);
  check((await rows(visitor))[0] === '等待對手，剛開始等 加入', `列表顯示等待時間：${await rows(visitor)}`);

  const extra = [];
  for (let i = 0; i < 22; i += 1) extra.push(await openRoom());
  await untilRows(visitor, 20);
  const { scrolls, inside } = await visitor.ev(`(() => {
    const ul = ${LIST}.querySelector('ul');
    const [a, b] = [ul.getBoundingClientRect(), ${LIST}.getBoundingClientRect()];
    return { scrolls: ul.scrollHeight > ul.clientHeight, inside: a.bottom <= b.bottom };
  })()`);
  check(scrolls && inside && (await K.fitsWindow(visitor)), '20 間時在自己的區塊內捲動，首頁仍放得下');
  await visitor.shot('lobby-full');

  // 兩人以真實滑鼠同時按同一間
  const rival = await openLobby(browser, '對手');
  await untilRows(rival, 20);
  await Promise.all([visitor, rival].map((page) => K.joinPublic(page, 0)));
  const GONE = `document.body.innerText.includes('已經有人加入、取消公開或關閉')`;
  let loser;
  for (let i = 0; i < 100 && !loser; i += 1) {
    for (const page of [visitor, rival]) if (await page.ev(GONE)) loser = page;
    await sleep(50);
  }
  check(loser && (await K.fitsWindow(loser)), '兩人同時按，沒搶到的留在首頁並看到原因，仍放得下');
  const winner = loser === visitor ? rival : visitor;
  await loser.shot('lobby-gone');
  for (const page of [visitor, rival]) check((await page.sent('room:join_public')).length === 1, `${page.name} 送出一次加入`);
  for (const client of extra) client.close();
  for (const page of [host, winner]) await K.waitPlaying(page);
  check(true, '按「加入」後開賽');

  await loser.mouse('mouseMoved', 5, 5); // 游標離開列表，才會換成最新的
  await loser.until(`${LIST}?.innerText.includes('比賽中，0 人觀看')`);
  await untilRows(loser, 1);
  await loser.shot('lobby-live');
  await K.joinPublic(loser, 0);
  await K.waitPlaying(loser);
  check(await loser.exists('spectator-bar'), '按「觀戰」進入比賽');
  await host.has('1 人觀看');

  const since = K.now();
  await K.pitch(host);
  await K.swing(winner, since);
  for (const page of [host, winner, loser]) await page.waitCount('hit:result', 0);
  check(true, '比賽正常進行，三端都收到結果');

  await host.close();
  await winner.has('目前沒有公開房間');
  check((await winner.text()).includes('建立房間'), '對手離開後回到首頁，列表是最新的');
  for (const page of [winner, loser]) {
    await checkConsole(page);
    await page.close();
  }
}

// 游標停在第 1 列時列表更新，原地按下去
async function checkHover(browser, label, change) {
  const rooms = [];
  const older = await openRoom({ isPublic: false }); // 較早建立，公開後會排到最前面
  for (let i = 0; i < 6; i += 1) rooms.push(await openRoom());
  const visitor = await openLobby(browser, '訪客');
  await untilRows(visitor, 6);
  const { listId } = (await latestList(visitor)).waiting[1];
  const point = await K.publicRoomPoint(visitor, 1);
  await visitor.mouse('mouseMoved', ...point);
  const before = await visitor.count('room:list');
  const expected = await change({ older, rooms });
  await visitor.waitCount('room:list', before);
  await sleep(200);
  await visitor.shot(`hover-${label}`);
  await visitor.click(...point);
  await sleep(300);
  const sent = (await visitor.sent('room:join_public')).map((m) => m.listId);
  if (expected === 'gone') {
    check(!sent.length, `${label}：原地按下沒有加入任何房間`);
    check((await rows(visitor))[1]?.includes('無法加入'), `${label}：原地註明無法加入`);
    await visitor.mouse('mouseMoved', 5, 5);
    await sleep(200);
    const shown = await rows(visitor);
    check(shown.length === 5 && !shown.some((row) => row.includes('無法加入')), `${label}：游標離開後換成最新的列表`);
  } else check(sent.length === 1 && sent[0] === listId, `${label}：原地按下，加入的是原本那一間`);
  await visitor.close();
  for (const client of [older, ...rooms]) client.close();
  await sleep(300);
}

// 游標停在「觀戰」上按下去，期間多一間房，再按上一頁
async function checkBack(browser) {
  const live = await openLiveRoom();
  const visitor = await openLobby(browser, '回上一頁的訪客');
  await untilRows(visitor, 1);
  await visitor.ev(`addEventListener('pageshow', (event) => { window.__restored = event.persisted; })`);
  await K.joinPublic(visitor, 0);
  await visitor.until(`location.search.includes('watch=')`);
  const other = await openRoom();
  await sleep(PUSH_MS + 200);
  await visitor.ev('history.back()');
  await visitor.until(`!location.search && Boolean(${LIST})`);
  check(await visitor.until('window.__restored === true', 3000).then(() => true, () => false), '上一頁由快取還原');
  await untilRows(visitor, 2).catch(() => {});
  check((await rows(visitor)).length === 2, `從觀戰回到首頁，游標沒動也看得到新房間：${(await rows(visitor)).join('、')}`);
  await visitor.close();
  for (const client of [other, ...live]) client.close();
  await sleep(300);
}

async function testUpdate(browser) {
  const proxy = await K.startProxy(Number(options.proxy), Number(new URL(url).port || 80));
  try {
    // 建立房間後 PUSH_MS 送出列表；在那一刻按下加入，列表會比加入的回應早到
    const DELAY = 700;
    await (await openLobby(browser, '取得位址')).close();
    const target = await openRoom();
    const live = await openLiveRoom(); // 等回應時「觀戰」也不能按，否則會離開剛進去的房間
    const slow = await openLobby(browser, '延遲的訪客', `http://localhost:${options.proxy}/`);
    await untilRows(slow, 2);
    proxy.setDelay(DELAY);
    const lists = await slow.count('room:list');
    const other = await openRoom();
    await sleep(PUSH_MS - 50);
    await K.joinPublic(slow, 0);
    await slow.waitCount('room:list', lists);
    const inRoom = await slow.count('room:loading');
    await sleep(60);
    const enabled = await slow.ev(`[...${LIST}?.querySelectorAll('button') ?? []].filter((b) => !b.disabled).length`);
    check(inRoom === 0 && enabled === 0, `單程延遲 ${DELAY}ms：回應之前列表更新，「加入」與「觀戰」仍停用（可按的有 ${enabled} 個）`);
    await K.joinPublic(slow, 0);
    await slow.waitCount('room:loading', 0);
    await sleep(DELAY * 2 + 200);
    check((await slow.sent('room:join_public')).length === 1, '再按一次也只送出一次');
    check(!(await slow.count('room:error')), '進入房間後沒有遲到的錯誤');
    await slow.close();
    for (const client of [target, other, ...live]) client.close();
  } finally {
    proxy.stop();
  }

  await sleep(300);
  await checkHover(browser, '上方的房間關閉', ({ rooms }) => rooms[0].close());
  await checkHover(browser, '最前面多一間', ({ older }) => older.send('room:set_public', { enabled: true }));
  await checkHover(browser, '上方的房間開賽', ({ rooms }) => void joinByCode(rooms[0].roomId));
  await checkHover(browser, '游標下的房間關閉', ({ rooms }) => {
    rooms[1].close();
    return 'gone';
  });

  await checkBack(browser);

  // 提示出現時，按鈕與列表都不移動
  const room = await openRoom();
  const visitor = await openLobby(browser, '看提示的訪客');
  await untilRows(visitor, 1);
  const positions = () => visitor.ev(`JSON.stringify([...document.querySelectorAll('button, input, li')].map((el) => Math.round(el.getBoundingClientRect().top)))`);
  const before = await positions();
  const showError = async () => {
    await visitor.send({ type: 'room:join_public', listId: 'nope' });
    await visitor.has('已經有人加入、取消公開或關閉');
  };
  await showError();
  check((await positions()) === before && (await K.fitsWindow(visitor)), '一則提示出現，按鈕與列表不動，放得下');
  await visitor.shot('notice-1');
  await visitor.press('建立房間');
  await visitor.has('房間代碼：');
  await visitor.ev('__ws.close()');
  await visitor.has('連線已中斷');
  await visitor.has('已連上伺服器');
  await untilRows(visitor, 1);
  check((await positions()) === before, '連線中斷的提示出現，按鈕與列表不動');
  await showError();
  check((await positions()) === before && (await K.fitsWindow(visitor)), '兩則提示同時出現，按鈕與列表不動，放得下');
  await visitor.shot('notice-2');
  await checkConsole(visitor);
  await visitor.close();
  room.close();
}

async function testTitle(browser) {
  const NOTICE = '對手已加入！';
  const host = await browser.open('背景房主', { focus: false }); // 沒有這個設定，被蓋住的分頁仍是 visible
  const waitTitle = (isNotice) => host.until(`(document.title === '${NOTICE}') === ${isNotice}`, 3000).then(() => true, () => false);
  const create = async () => {
    const { room } = await K.createRoom(host, url);
    wsUrl ??= await host.ev('__ws.url');
    return room;
  };

  await host.front();
  let room = await create();
  let guest = await joinByCode(room);
  await host.has('準備開始');
  check((await host.ev('document.visibilityState')) === 'visible' && !(await waitTitle(true)), '分頁在前景時，標題不變');
  guest.close();

  room = await create();
  let uncover = await K.cover(browser, host);
  check((await host.ev('document.visibilityState')) === 'hidden', '房主的分頁在背景');
  guest = await joinByCode(room);
  check(await waitTitle(true), '有人加入，標題改成提醒');
  await uncover();
  check(await waitTitle(false), `回到前景，標題恢復：${await host.ev('document.title')}`);
  guest.close();

  room = await create();
  uncover = await K.cover(browser, host);
  guest = await joinByCode(room);
  const shown = await waitTitle(true);
  guest.close();
  check(shown && (await waitTitle(false)), '還在背景時對手離開，標題恢復');
  guest = await joinByCode(room); // 房主回到等待，房間還在
  check(await waitTitle(true), '回到等待後又有人加入，標題仍會提醒');
  await uncover();
  check(await waitTitle(false), '回到前景，標題恢復');
  guest.close();
  await host.has('對手離開了，繼續等待');
  await checkConsole(host);
}

const PARTS = { basic: testBasic, update: testUpdate, title: testTitle };
let browser;
await K.run(
  async () => {
    if (options.part && !PARTS[options.part]) throw new Error(`--part 只能是 ${Object.keys(PARTS).join('、')}`);
    for (const [name, test] of Object.entries(PARTS)) {
      if (options.part && options.part !== name) continue;
      console.log(`== ${name}`);
      browser = await K.launch({ ...options, background: name === 'title' });
      await test(browser);
      await browser.close();
    }
  },
  async () => {
    for (const ws of sockets) ws.close();
    await browser?.close();
  },
);
