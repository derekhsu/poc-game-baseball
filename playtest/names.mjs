// 暱稱：首頁欄位、邀請連結的小畫面（第一次與第二次）、記分板、公開房間列表、同名與看不見的字元。約 40 秒。
//   node playtest/names.mjs
// 測試對象不可有其他公開房間。

import * as K from './lib.mjs';

const { check, sleep } = K;
const options = K.readOptions();
const { url, W, H } = options;
const [FULL, FULL2] = K.FULL_NAMES;

const LIST = `document.querySelector('[data-testid="public-rooms"]')`;
const rows = (page) =>
  page.ev(`[...(${LIST}?.querySelectorAll('li') ?? [])].map((li) => ({
    text: li.innerText.replace(/\\s+/g, ' '),
    height: li.getBoundingClientRect().height,
    cut: [...li.querySelectorAll('span, div')].filter((el) => !el.children.length && el.scrollWidth > el.clientWidth).length,
  }))`);
const boardWidth = (page) => page.ev(`Math.round(document.querySelector('[data-testid="scoreboard"]').getBoundingClientRect().width)`);
const boardText = (page) => page.ev(`document.querySelector('[data-testid="scoreboard"]').textContent`);
const actionsPlace = (page) =>
  page.ev(`JSON.stringify([...document.querySelectorAll('button')].filter((b) => b.textContent.includes('房間')).map((b) => b.getBoundingClientRect()).concat(${LIST}.getBoundingClientRect()))`);
const buttonCenter = (page, text) =>
  page.ev(`(() => { const r = [...document.querySelectorAll('button')].find((b) => b.textContent === '${text}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
const order = async (page) => (await page.ev(`__sent.map((m) => m[1].type)`)).filter((type) => ['player:set_name', 'room:join', 'room:spectate'].includes(type));

const browser = await K.launch(options);
await K.run(async () => {
  const open = async (name) => {
    const page = await browser.open(name, { url });
    await page.has('球員模型已載入', 60000);
    await page.has('已連上伺服器');
    return page;
  };

  console.log('首頁');
  const visitor = await open('訪客');
  const place = await actionsPlace(visitor);
  check(await K.fitsWindow(visitor), `${W}x${H} 首頁沒有超出視窗`);
  check((await visitor.text()).includes('首頁上的任何人都看得到'), '欄位旁有說明');
  await K.typeName(visitor, `  ${FULL}超過的部分`);
  check((await visitor.sent('player:set_name')).length === 0, '打字時不送出');
  await visitor.click(5, 5); // 離開欄位
  await sleep(200);
  check((await visitor.sent('player:set_name')).map((m) => m.name).join() === FULL, '離開欄位送出整理後的名字');
  await visitor.go(url);
  await visitor.has('已連上伺服器');
  check((await visitor.ev(`document.querySelector('[data-testid="nickname"]').value`)) === FULL, '下次自動帶入');
  await visitor.shot(`${W}-首頁`);

  console.log('房主與邀請連結');
  const host = await open('房主');
  const { room, watchUrl } = await K.createRoom(host, url, { spectate: true, isPublic: true, name: FULL });
  const guest = await browser.open('受邀者');
  await guest.go(`${url}?room=${room}`);
  await guest.until(`!!document.querySelector('[data-testid="invite"]')`, 60000);
  await guest.has('已連上伺服器');
  await sleep(500);
  check((await guest.count('room:loading')) + (await guest.count('game:ready')) === 0, '第一次進來先問名字，還沒加入');
  check(await K.fitsWindow(guest), `${W}x${H} 邀請小畫面沒有超出視窗`);
  await guest.shot(`${W}-邀請`);
  await K.typeName(guest, '阿\u200b明\u202e');
  await guest.press('加入比賽');
  for (const page of [host, guest]) await K.waitPlaying(page);
  check((await order(guest)).join() === 'player:set_name,room:join', `名字在加入之前送出：${await order(guest)}`);
  const ready = (await host.received('game:ready'))[0];
  check(ready.names.guest === '阿明', `看不見的字元已移除：${JSON.stringify(ready.names)}`);
  check((await boardText(host)).includes('阿明'), '房主的記分板顯示對手的名字');
  check((await boardText(guest)).includes(FULL) && (await boardText(guest)).includes('你'), '打者看到「你」與房主的名字');
  await guest.shot(`${W}-記分板-打者`);
  await host.shot(`${W}-記分板-投手`);

  console.log('第一球前對手離開，換人加入');
  await guest.go(url); // 離開比賽
  await host.has('對手離開了', 10000);
  const other = await browser.open('第二位');
  await K.joinRoom(other, url, room, { name: FULL2 });
  for (const page of [host, other]) await K.waitPlaying(page);
  check((await boardText(host)).includes(FULL2) && !(await boardText(host)).includes('阿明'), '顯示新對手的名字');
  const width = await boardWidth(host);
  check(width <= W - 32, `12 個全形字的記分板寬 ${width}px`);

  console.log('第二次從邀請連結進來');
  const second = await open('第二次房主');
  const next = await K.createRoom(second, url);
  await guest.go(`${url}?room=${next.room}`);
  for (const page of [second, guest]) await K.waitPlaying(page);
  check(!(await guest.exists('invite')) && (await guest.received('game:ready')).at(-1).names.guest === '阿明', '不再詢問，帶著存下的名字加入');
  check((await order(guest)).join() === 'player:set_name,room:join', '自動加入也先送名字');
  check((await boardText(guest)).includes('對手'), '沒取名的房主顯示「對手」');

  console.log('留空加入的人，第二次也不再詢問');
  const blankHost = await open('空白房主');
  const blank = await browser.open('空白受邀者');
  await K.joinRoom(blank, url, (await K.createRoom(blankHost, url)).room);
  for (const page of [blankHost, blank]) await K.waitPlaying(page);
  check((await boardText(blankHost)).includes('對手') && (await boardText(blank)).includes('對手'), '兩人都沒取名顯示「對手」');
  const again = await open('空白房主二');
  await blank.go(`${url}?room=${(await K.createRoom(again, url)).room}`);
  await K.waitPlaying(blank);
  check(!(await blank.exists('invite')), '第二次直接加入');

  console.log('同名與觀戰');
  const watcher = await browser.open('觀眾', { url: watchUrl });
  await K.waitPlaying(watcher);
  check(!(await watcher.exists('invite')), '觀戰連結不問名字');
  const watched = await boardText(watcher);
  check(watched.includes(`紅隊 ${FULL}`) && watched.includes(`藍隊 ${FULL2}`), `觀戰顯示隊伍與名字：${watched}`);
  check((await boardWidth(watcher)) <= W - 32, `觀戰的記分板寬 ${await boardWidth(watcher)}px`);
  await watcher.shot(`${W}-觀戰`);
  const twinHost = await open('同名房主');
  const twin = await K.createRoom(twinHost, url, { spectate: true, isPublic: true, name: '小明' });
  const twinGuest = await browser.open('同名對手');
  await K.joinRoom(twinGuest, url, twin.room, { name: '小明' });
  for (const page of [twinHost, twinGuest]) await K.waitPlaying(page);
  const twinWatcher = await browser.open('同名觀眾', { url: twin.watchUrl });
  await K.waitPlaying(twinWatcher);
  const twins = await boardText(twinWatcher);
  check(twins.includes('紅隊 小明') && twins.includes('藍隊 小明'), `兩人同名仍分得出來：${twins}`);
  await twinWatcher.shot(`${W}-觀戰-同名`);

  console.log('公開房間列表');
  const waiting = await open('等待房主');
  await K.createRoom(waiting, url, { isPublic: true, name: FULL });
  const plain = await open('沒名字房主');
  await K.createRoom(plain, url, { isPublic: true });
  const lobby = await open('看列表的人');
  await lobby.until(`${LIST}.querySelectorAll('li').length === 4`, 15000);
  const listed = await rows(lobby);
  console.log('       ', listed.map((row) => `${row.text}（高 ${row.height}，截斷 ${row.cut}）`).join('\n        '));
  check(listed.some((row) => row.text.startsWith(`${FULL} 等待對手`)), '等待中顯示房主的名字');
  check(listed.some((row) => row.text.includes(`${FULL} 對 ${FULL2}`)), '比賽中顯示雙方的名字');
  check(listed.some((row) => row.text === '等待對手，剛開始等 加入'), '沒取名維持原本的寫法');
  check(new Set(listed.map((row) => row.height)).size === 1, `各列高度相同：${listed.map((row) => row.height)}`);
  check(listed.every((row) => row.cut === 0), '12 個全形字沒有被截斷');
  check(await K.fitsWindow(lobby), `${W}x${H} 有列表時沒有超出視窗`);
  check((await actionsPlace(lobby)) === place, '列表出現後按鈕與列表沒有移位');
  await lobby.shot(`${W}-房間列表`);

  console.log('模型還在下載時雙擊「加入比賽」');
  // 「加入比賽」與準備畫面的「離開房間」在同一個位置，第二下不可離開剛進去的房間
  const slowHost = await open('慢速房主');
  const slowRoom = (await K.createRoom(slowHost, url)).room;
  const held = [];
  const slow = await browser.open('慢速受邀者', {
    before: async (page) => {
      page.onEvent((event) => {
        if (event.method === 'Fetch.requestPaused') held.push(event.params.requestId);
      });
      await page.cdp('Fetch.enable', { patterns: [{ urlPattern: '*.fbx' }] });
    },
  });
  await slow.go(`${url}?room=${slowRoom}`);
  await slow.until(`!!document.querySelector('[data-testid="invite"]')`, 60000);
  await slow.has('已連上伺服器');
  const point = await buttonCenter(slow, '加入比賽');
  await slow.click(...point);
  await sleep(200);
  await slow.has('準備開始');
  const overlaps = await slow.ev(`document.elementFromPoint(${point}).textContent === '離開房間'`);
  await slow.click(...point);
  await sleep(300);
  check(overlaps && (await slow.text()).includes('準備開始'), `雙擊後仍在準備畫面（第二下按在「離開房間」上：${overlaps}）`);
  await slow.until(`![...document.querySelectorAll('button')].find((b) => b.textContent === '離開房間').disabled`, 3000);
  await slow.press('離開房間');
  await slow.has('建立房間');
  await slowHost.has('對手離開了');
  check(true, '稍後按「離開房間」仍然有效');
  await slow.cdp('Fetch.disable');

  console.log('邀請小畫面的出口');
  const lost = await browser.open('斷線的受邀者');
  await lost.go(`${url}?room=ABCDEF`);
  await lost.until(`!!document.querySelector('[data-testid="invite"]')`, 60000);
  await lost.has('已連上伺服器');
  await lost.ev('__ws.close()'); // 網頁看來與連線意外中斷相同
  await lost.has('連線已中斷');
  check(!(await lost.exists('invite')), '等待時斷線回到首頁並看到說明');
  const gone = await browser.open('房間不存在的受邀者');
  await K.joinRoom(gone, url, 'ZZZZZZ');
  await gone.has('找不到這個房間');
  check(!(await gone.exists('invite')), '房間不存在回到首頁並看到說明');
  await gone.shot(`${W}-找不到房間`);
  const back = await browser.open('按上一頁的受邀者');
  await back.go(`${url}?room=ABCDEF`);
  await back.until(`!!document.querySelector('[data-testid="invite"]')`, 60000);
  await back.has('已連上伺服器');
  await back.ev('window.__marker = 1');
  await back.go(`${url}favicon.ico`);
  await sleep(500);
  await back.ev('history.back()');
  await sleep(1500);
  const restored = await back.ev('window.__marker === 1');
  // 代碼還沒送出，邀請要留著（例如在 Google 的登入頁按了上一頁）
  if (restored) check(!(await back.text()).includes('連線已中斷') && (await back.exists('invite')), '從上一頁快取還原：邀請還在');
  else console.log('  略過  這次沒有用到上一頁快取（重新載入）');

  for (const page of [host, guest, watcher, lobby]) {
    const errors = await page.ev('__errs');
    check(errors.length === 0, `${page.name} console ${errors.slice(0, 3).join(' / ') || '乾淨'}`);
  }
}, browser.close);
