// 比賽中的文字聊天：三方互傳、打字不影響遊戲操作、滑鼠照常投打、洗版被拒、隱藏開關、再來一局保留與換對手清空。約 85 秒。
//   node playtest/chat.mjs
// 組字（注音、拼音）只能用合成的鍵盤事件測，不等於真的輸入法。

import * as K from './lib.mjs';

const { check, sleep, CHAT_INPUT, openChat, say, chatLines } = K;
const options = K.readOptions();
const { url } = options;
const [A, B] = K.FULL_NAMES;

const browser = await K.launch(options);
await K.run(async () => {
  const host = await browser.open('host');
  const guest = await browser.open('guest');
  const watcher = await browser.open('watcher');
  const { room, watchUrl } = await K.createRoom(host, url, { spectate: true, name: A });
  check(!(await host.exists('chat')), '等待對手時沒有聊天');
  await watcher.go(watchUrl);
  await watcher.until(`__recv.some((m) => m[1].type === 'spectate:state')`, 60000);
  await K.joinRoom(guest, url, room, { name: B });
  for (const page of [host, guest, watcher]) await K.waitPlaying(page);
  await host.has('移動滑鼠瞄準');

  const value = (page) => page.ev(`${CHAT_INPUT}?.value ?? null`);
  const focused = (page) => page.ev(`document.activeElement === ${CHAT_INPUT} && !!${CHAT_INPUT}`);
  const center = (page, selector) =>
    page.ev(`(() => { const r = ${selector}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  const chatButton = (page) => center(page, `document.querySelector('[data-testid="chat-button"]')`);
  // 聊天介面在滑鼠移動之前不接受點擊，移過去後要等畫面更新才按
  const moveTo = async (page, point) => {
    await page.mouse('mouseMoved', ...point);
    await sleep(100);
  };
  const isPressing = async (page) => /蓄力中|放開就試揮|放開就揮棒/.test(await panelText(page));
  const panelText = (page) => page.ev(`document.querySelector('[data-testid="batting-panel"]')?.textContent ?? ''`);
  const pitchText = (page) => page.ev(`document.querySelector('[data-testid="pitch-panel"]')?.textContent ?? ''`);

  console.log('互傳');
  await say(host, '房主說話');
  await say(guest, '客人說話');
  await say(watcher, '觀眾說話');
  for (const page of [host, guest, watcher]) {
    await page.until(`document.querySelectorAll('[data-testid="chat-message"]').length === 3`, 5000);
  }
  const [h, g, w] = await Promise.all([host, guest, watcher].map(chatLines));
  check(h[0] === '你：房主說話' && h[1].startsWith(B) && h[2] === '觀眾：觀眾說話', `房主看到 ${h.join('／')}`);
  check(g[0].startsWith(A) && g[1] === '你：客人說話', `客人看到 ${g.join('／')}`);
  check(w[0].startsWith(A) && w[1].startsWith(B) && w[2] === '你：觀眾說話', `觀眾看到 ${w.join('／')}`);

  console.log('800x600 與窄高視窗不互相遮住（最長的內容）');
  // 聊天的按鈕與訊息不可蓋到畫面上的其他東西；大字在聊天之上，不檢查
  const overlapping = `(() => {
    const rect = (el) => { const r = el?.getBoundingClientRect(); return r?.width ? [r.left, r.top, r.right, r.bottom] : null; };
    const byId = (id) => rect(document.querySelector('[data-testid="' + id + '"]'));
    const chat = [...document.querySelectorAll('[data-testid="chat-button"], [data-testid="chat-recent"] li, [data-testid="chat-panel"], [data-testid="chat-notice"]')].map(rect);
    const others = {
      記分板: byId('scoreboard'), 關房預告: byId('closing-notice'), 人數: byId('spectator-count'),
      打者面板: byId('batting-panel'), 投球面板: byId('pitch-panel'), 觀戰列: byId('spectator-bar'),
    };
    for (const b of document.querySelectorAll('button')) if (b.textContent === '再來一局' || b.textContent === '回首頁') others[b.textContent] = rect(b);
    [...document.querySelectorAll('h1, h1 ~ p')].forEach((el, i) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      others['結果文字' + i] = rect(range);
    });
    if (document.querySelector('#game-canvas canvas')) {
      const apply = (m, v) => [0, 1, 2, 3].map((i) => m[i] * v[0] + m[i + 4] * v[1] + m[i + 8] * v[2] + m[i + 12] * v[3]);
      const project = (p) => {
        const q = apply(__cam.projectionMatrix.elements, apply(__cam.matrixWorldInverse.elements, [...p, 1]));
        return [((q[0] / q[3] + 1) / 2) * innerWidth, ((1 - q[1] / q[3]) / 2) * innerHeight];
      };
      const bounds = (x1, x2, y1, y2, z) => {
        const s = [[x1, y1, z], [x2, y1, z], [x1, y2, z], [x2, y2, z]].map(project);
        return [Math.min(...s.map((p) => p[0])), Math.min(...s.map((p) => p[1])), Math.max(...s.map((p) => p[0])), Math.max(...s.map((p) => p[1]))];
      };
      others.打者 = bounds(-1.55, -0.8, 0, 1.9, 0.5);
      others.好球帶 = bounds(-0.3, 0.3, 0.5, 1.2, 0.1);
      // 打者鏡頭另查投手：右邊界是整個投球動作中左手伸到最遠的地方（batterView.js 的 PITCHER_REACH_RIGHT）
      if (__cam.fov === 22.5) others.投手 = bounds(-0.5, 0.85, 0.92, 2, -17.62);
    }
    const hits = Object.entries(others).filter(([, o]) => o && chat.some((c) => c[0] < o[2] && o[0] < c[2] && c[1] < o[3] && o[1] < c[3]));
    const outside = chat.some((c) => c[0] < 0 || c[2] > innerWidth || c[3] > innerHeight);
    return { messages: document.querySelectorAll('[data-testid="chat-message"]').length, hits: [...hits.map(([name]) => name), ...(outside ? ['超出視窗'] : [])] };
  })()`;
  const resize = async (page, width, height) => {
    await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
  };
  const NARROW = [[700, 1000], [720, 850]];
  // 幾個畫面同時量：收起的訊息 8 秒就淡出
  const checkOverlap = (targets, { expanded = false } = {}) =>
    Promise.all(targets.map(async ([page, label]) => {
      const results = [];
      for (const [width, height] of [[800, 600], ...NARROW]) {
        await resize(page, width, height);
        const { messages, hits } = await page.ev(overlapping);
        results.push({ size: `${width}x${height}`, messages, hits });
        if (width !== 700) await page.shot(`${width}-${label}${expanded ? '-展開' : ''}`);
      }
      await resize(page, options.W, options.H);
      const bad = results.filter((r) => r.messages < 4 || r.hits.length > 0);
      check(bad.length === 0, `${label}${expanded ? '展開' : ''}（800x600、700x1000、720x850）：${bad.map((r) => `${r.size} ${r.messages} 則 ${r.hits.join('、')}`).join('；') || '沒有遮擋'}`);
    }));
  const longest = (mark) => mark.repeat(60);
  await sleep(4000); // 觀眾的頻率額度
  await say(host, longest('甲'));
  await say(guest, longest('乙'));
  await say(watcher, longest('丙'));
  await say(watcher, longest('丁'));
  await checkOverlap([[host, '投手'], [guest, '打者'], [watcher, '觀戰轉播']]);
  await watcher.press('切換到打者後方');
  await checkOverlap([[watcher, '觀戰打者後方']]);
  await openChat(guest);
  await checkOverlap([[guest, '打者']], { expanded: true });
  await guest.stroke('Escape');
  await watcher.press('切換到轉播視角');

  console.log('打者打字');
  await openChat(guest);
  const stanceBefore = (await guest.sent('batter:move')).length;
  for (const code of ['KeyA', 'KeyD', 'Digit1', 'Digit8']) await guest.stroke(code);
  check((await value(guest)) === 'ad18', `A、D、數字打得進輸入框（${await value(guest)}）`);
  await guest.stroke('ArrowLeft');
  await guest.stroke('ArrowLeft');
  const caret = await guest.ev(`${CHAT_INPUT}.selectionStart`);
  await guest.stroke('ArrowRight');
  check(caret === 2 && (await guest.ev(`${CHAT_INPUT}.selectionStart`)) === 3, '左右鍵移動游標');
  check((await guest.sent('batter:move')).length === stanceBefore, '站位沒有移動');
  await guest.stroke('Escape');
  check(!(await guest.exists('chat-input')), 'Esc 收起');
  await openChat(guest);
  check((await value(guest)) === 'ad18', '草稿保留');

  console.log('組字（合成事件，不等於真的輸入法）');
  const synthetic = (key, extra) =>
    guest.ev(`${CHAT_INPUT}.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true, cancelable: true, ...${JSON.stringify(extra)} }))`);
  const sentBefore = (await guest.sent('chat:send')).length;
  await synthetic('Enter', { isComposing: true });
  await synthetic('Enter', { keyCode: 229 });
  await synthetic('Escape', { isComposing: true });
  check((await guest.sent('chat:send')).length === sentBefore && (await focused(guest)), '組字中的 Enter 不送出，Esc 不收起');
  await guest.ev(`${CHAT_INPUT}.select()`);
  await guest.cdp('Input.insertText', { text: ' ' });
  await guest.stroke('Enter');
  check((await guest.sent('chat:send')).length === sentBefore && !(await guest.exists('chat-input')), '空白的 Enter 只收起');

  console.log('按住 D 時開啟聊天');
  await guest.stroke('KeyD', { hold: true });
  await sleep(350);
  await guest.stroke('Enter');
  const moved = (await guest.sent('batter:move')).length;
  await sleep(400);
  check(moved > stanceBefore && (await guest.sent('batter:move')).length === moved, `連續移動在開啟時停下（移了 ${moved - stanceBefore} 次）`);
  await guest.stroke('KeyD', { release: true });
  await guest.stroke('Escape');

  console.log('點「💬」不蓄力、不投出');
  const button = await chatButton(guest);
  await moveTo(guest, button);
  await guest.mouse('mousePressed', ...button);
  await sleep(300);
  check(!(await isPressing(guest)), '按住「💬」沒有蓄力');
  await guest.mouse('mouseReleased', ...button);
  check(await focused(guest), '點「💬」開啟並聚焦輸入框');
  check((await guest.ev(`getComputedStyle(${CHAT_INPUT}).cursor`)) === 'text', '打者在聊天介面上看得到游標');
  await host.click(...(await K.toScreen(host, 0, 0)));
  await host.has('重選落點');
  await openChat(host);
  await host.stroke('Digit2');
  check((await pitchText(host)).includes('四縫線直球') && !(await pitchText(host)).includes('力道'), '輸入中按 2 不選球種');
  await host.stroke('Escape');
  check((await pitchText(host)).includes('四縫線直球'), 'Esc 只收起聊天，不重選落點');
  await sleep(100);
  await host.stroke('Digit1'); // 進入力量條
  await host.has('點一下投出');
  await sleep(400);
  const hostButton = await chatButton(host);
  await moveTo(host, hostButton);
  await host.click(...hostButton);
  check((await host.sent('pitch:throw')).length === 0 && (await focused(host)), '力量條擺動中點「💬」不投出');

  console.log('輸入中用滑鼠投打');
  const hostPanel = await center(host, `document.querySelector('[data-testid="pitch-panel"] p')`);
  const since = K.now();
  await host.click(...hostPanel);
  await K.swing(guest, since, { held: 400 });
  check(await focused(host), '投出後焦點仍在投手的輸入框');
  await guest.waitCount('hit:result', 0);
  const [first] = await guest.received('hit:result');
  check(first.swung && (await focused(guest)), '打者揮到棒，焦點仍在輸入框');
  await K.waitResultDone(host, first);

  console.log('蓄力中按 Enter');
  await guest.stroke('Escape');
  await host.stroke('Escape');
  const at = K.now();
  await K.pitch(host, {});
  const incoming = await K.waitIncoming(guest, at);
  const point = await K.toScreen(guest, incoming.targetX, incoming.targetY);
  await guest.mouse('mouseMoved', ...point);
  await guest.mouse('mousePressed', ...point);
  await guest.stroke('Enter');
  await sleep(incoming.arriveAt - K.now());
  await guest.mouse('mouseReleased', ...point);
  await guest.waitCount('hit:result', 1);
  const second = (await guest.received('hit:result'))[1];
  check(second.swung && (await focused(guest)), '開啟聊天不取消蓄力');
  await guest.stroke('Escape');
  await K.waitResultDone(host, second);

  console.log('球場鏡頭');
  const opacities = (page) => page.ev(`[...document.querySelectorAll('[data-testid="chat-recent"] li')].map((li) => +getComputedStyle(li).opacity)`);
  await sleep(3000); // 頻率額度
  await say(host, '看球');
  await say(guest, '看球了');
  const fly = K.now();
  await K.pitch(host, {});
  await K.swing(guest, fly, { held: 650 });
  for (const page of [host, guest]) {
    await page.until(`(() => { const all = [...document.querySelectorAll('[data-testid="chat-recent"] li')]; return all.length > 0 && all.some((li) => Math.abs(getComputedStyle(li).opacity - 0.2) < 0.01); })()`, 6000)
      .then(() => check(true, `${page.name} 球在飛時訊息淡到 0.2`), () => check(false, `${page.name} 球在飛時訊息淡到 0.2`));
  }
  await openChat(guest);
  check((await guest.ev(`+getComputedStyle(document.querySelector('[data-testid="chat-message"]')).opacity`)) === 1, '展開輸入中維持原樣');
  await guest.stroke('Escape');
  const third = (await guest.received('hit:result')).at(-1);
  check(Boolean(third.play), '球有飛出去');
  await K.waitResultDone(host, third);
  await sleep(300);
  const after = await opacities(host);
  check(after.length > 0 && after.every((o) => o === 1), `切回原本鏡頭後恢復（${after.join(', ')}）`);

  console.log('每球回應一次');
  // 到這裡三球都是用滑鼠打的，期間開過聊天、打過字、按過 Enter；等大字消失後再等一下，才抓得到晚到的重複回應
  await sleep(1500);
  const answers = (await guest.sent('swing:attempt')).length + (await guest.sent('pitch:no_swing')).length;
  const results = await guest.count('hit:result');
  check(results === 3 && answers === 3, `${results} 球，回應 ${answers} 次`);

  console.log('按鈕的焦點');
  const view = () => watcher.ev(`document.querySelector('[data-testid="spectator-bar"] button').textContent`);
  const viewButton = `document.querySelector('[data-testid="spectator-bar"] button')`;
  const before = await view();
  await watcher.click(...(await center(watcher, viewButton)));
  const clicked = await view();
  await watcher.stroke('Enter');
  check(clicked !== before && (await view()) === clicked && (await focused(watcher)), '滑鼠點過的按鈕：Enter 開啟聊天，不再按一次');
  await watcher.stroke('Escape');
  await watcher.ev(`document.activeElement.blur()`);
  await watcher.stroke('Tab'); // 💬
  await watcher.stroke('Tab'); // 切換視角（觀戰列在聊天之前）
  await watcher.ev(`${viewButton}.focus()`);
  await watcher.stroke('Enter');
  check((await view()) !== clicked && !(await watcher.exists('chat-input')), 'Tab 移到的按鈕：Enter 照常按下，不開聊天');

  console.log('洗版');
  await sleep(5500);
  const received = (await host.received('chat:message')).length;
  for (let i = 0; i < 7; i += 1) await say(guest, `洗版${i}`);
  await guest.waitCount('chat:rejected', 0);
  await sleep(300);
  const rejected = (await guest.received('chat:rejected')).length;
  const delivered = (await host.received('chat:message')).length - received;
  check(rejected >= 1 && delivered + rejected === 7 && delivered >= 5, `送到 ${delivered} 則，拒絕 ${rejected} 則`);
  check(await guest.exists('chat-notice'), '顯示太快的提示');
  await openChat(guest);
  check((await value(guest)).startsWith('洗版'), `被拒絕的草稿還原（${await value(guest)}）`);
  await guest.ev(`${CHAT_INPUT}.select()`);
  await guest.cdp('Input.insertText', { text: ' ' });
  await guest.stroke('Enter');
  check((await guest.ev(`__socks.length`)) === 1 && (await guest.ev(`__ws.readyState`)) === 1, '沒有斷線');

  console.log('隱藏');
  await openChat(host);
  const toggle = async (testId) => host.click(...(await center(host, `document.querySelector('[data-testid="${testId}"]')`)));
  const count = async (text) => (await chatLines(host)).filter((line) => line.includes(text)).length;
  await toggle('hide-players');
  check((await count('客人說話')) === 0 && (await count('觀眾說話')) === 1 && (await count('房主說話')) === 1, '隱藏對手訊息，自己與觀眾的還在');
  await toggle('hide-spectators');
  check((await count('觀眾說話')) === 0 && (await count('房主說話')) === 1, '隱藏觀眾留言');
  await sleep(100);
  check(await focused(host), '按開關後焦點回到輸入框');
  await toggle('hide-players');
  await toggle('hide-spectators');
  check((await count('客人說話')) === 1 && (await count('觀眾說話')) === 1, '取消隱藏後回來');
  await toggle('hide-spectators');
  await host.stroke('Escape'); // 焦點可能還在開關上
  check(!(await host.exists('chat-input')), '焦點在開關上時 Esc 也收起');

  console.log('打完與再來一局');
  // 直接送訊息快速打完。第一個換局時檢查聊天換邊；打完時房主開著輸入框
  const quickPitch = async (from, to) => {
    await from.send({ type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 });
    await sleep(100);
    await to.send({ type: 'pitch:no_swing' });
    await sleep(100);
  };
  const mark = (page) => page.ev(`(() => { const el = ${CHAT_INPUT}; el.__same = true; window.__ended = 0; el.addEventListener('compositionend', () => { window.__ended += 1; }); })()`);
  const compose = (page, text) => page.cdp('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  const unbroken = async (page, label, text) => {
    const state = await page.ev(`({ same: ${CHAT_INPUT}?.__same === true, focused: document.activeElement === ${CHAT_INPUT}, value: ${CHAT_INPUT}?.value, ended: window.__ended })`);
    check(state.same && state.focused && state.value === text && state.ended === 0, `${label}：同一個輸入框、焦點、草稿與組字都沒中斷（${JSON.stringify(state)}）`);
  };
  const chatBox = (page, selector) => center(page, `document.querySelector('[data-testid="${selector}"]')`);
  const clickInPlace = async (page, [x, y], held = 0) => {
    await page.mouse('mousePressed', x, y);
    await sleep(held);
    await page.mouse('mouseReleased', x, y);
  };

  console.log('觀戰切視角時正在輸入');
  await watcher.ev(`document.activeElement.blur()`); // 剛才用 Tab 移到的按鈕還留著焦點
  await openChat(watcher);
  await mark(watcher);
  await compose(watcher, 'ㄅㄆ');
  const side = () => watcher.ev(`document.querySelector('[data-testid="chat"]').getBoundingClientRect().left < innerWidth / 2`);
  const wasLeft = await side();
  await watcher.click(...(await center(watcher, viewButton)));
  await sleep(200);
  check((await side()) !== wasLeft, '聊天換邊');
  await unbroken(watcher, '切視角', 'ㄅㄆ');
  await watcher.ev(`document.activeElement.blur()`);
  await watcher.stroke('Enter');
  await watcher.stroke('Escape');

  console.log('換局時聊天換邊');
  // 房主在換局後是打者（聊天到右上），游標先停在那裡；客人正在組字，換局後是投手（面板到左側）
  const hostSpot = [options.W - 34, 99];
  await host.mouse('mouseMoved', ...hostSpot);
  await openChat(guest);
  await mark(guest);
  await compose(guest, 'ㄇㄈ');
  const guestSpot = [60, 200];
  await guest.mouse('mouseMoved', ...guestSpot);
  while ((await host.count('inning:switch')) === 0) await quickPitch(host, guest);
  await host.until(`!!document.querySelector('[data-testid="batting-panel"]')`);
  await guest.until(`!!document.querySelector('[data-testid="pitch-panel"]')`);
  await sleep(600); // 投手的點擊保護
  await unbroken(guest, '換局', 'ㄇㄈ');
  const at2 = await guest.ev(`(() => { const r = document.querySelector('[data-testid="chat-panel"]').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })()`);
  check(guestSpot[0] > at2[0] && guestSpot[0] < at2[2] && guestSpot[1] > at2[1] && guestSpot[1] < at2[3], '面板剛好出現在客人的游標下');
  await clickInPlace(guest, guestSpot);
  check((await pitchText(guest)).includes('四縫線直球') && (await focused(guest)), '游標沒動過的點擊照常選落點');
  const button2 = await chatBox(host, 'chat-button');
  check(Math.hypot(button2[0] - hostSpot[0], button2[1] - hostSpot[1]) < 12, '「💬」剛好出現在房主的游標下');
  await host.mouse('mousePressed', ...hostSpot);
  await sleep(300);
  const charging = await panelText(host);
  await host.mouse('mouseReleased', ...hostSpot);
  check(charging.includes('放開就試揮') && !(await host.exists('chat-input')), '游標沒動過時按下照常蓄力，沒有開啟聊天');
  await moveTo(host, [hostSpot[0] - 2, hostSpot[1] + 2]);
  await host.click(hostSpot[0] - 2, hostSpot[1] + 2);
  check(await host.exists('chat-input'), '移動滑鼠之後可以按「💬」');
  await host.stroke('Escape');
  await guest.mouse('mouseMoved', guestSpot[0] + 2, guestSpot[1]);
  await guest.stroke('Escape'); // 收起聊天
  await guest.stroke('Escape'); // 重選落點
  await openChat(guest);
  await guest.ev(`${CHAT_INPUT}.select()`);
  await guest.cdp('Input.insertText', { text: ' ' });
  await guest.stroke('Enter');

  await openChat(host);
  await host.cdp('Input.insertText', { text: '打到一半' });
  let pitcher = guest;
  let batter = host;
  while (!(await host.ev(`__recv.some((m) => m[1].type === 'game:over')`))) {
    const switched = await host.count('inning:switch');
    for (let i = 0; i < 9 && (await host.count('inning:switch')) === switched && !(await host.count('game:over')); i += 1) {
      await quickPitch(pitcher, batter);
    }
    [pitcher, batter] = [batter, pitcher];
  }
  // 觀戰者的畫面還在播排隊中的球：伺服器已經打完，要告訴他沒送出
  await say(watcher, '打完了');
  await watcher.until(`document.querySelector('[data-testid="chat-notice"]')?.textContent === '比賽已結束，不能再發言'`, 3000)
    .then(() => check(true, '打完後觀眾送出：提示比賽已結束'), () => check(false, '打完後觀眾送出：提示比賽已結束'));
  for (const page of [host, guest]) await page.has('再來一局', 90000);
  await host.until(`document.activeElement === ${CHAT_INPUT}`, 5000).catch(() => {});
  check((await value(host)) === '打到一半' && (await focused(host)), `輸入中打完比賽：結果畫面的輸入框保留草稿與焦點（${await value(host)}）`);
  await host.ev(`${CHAT_INPUT}.select()`);
  await host.cdp('Input.insertText', { text: ' ' });
  await host.stroke('Enter');
  await say(host, '再打一場');
  await guest.until(`__recv.some((m) => m[1].type === 'chat:message' && m[1].text === '再打一場')`);
  // 兩條連線收到的先後不一定，要等房主自己的畫面出現
  await host.until(`document.querySelector('[data-testid="chat-recent"]')?.textContent.includes('再打一場')`);
  await say(host, longest('戊'));
  for (const text of ['己', '庚']) await say(guest, longest(text));
  await host.until(`document.querySelector('[data-testid="chat-recent"]')?.textContent.includes('庚庚')`);
  await checkOverlap([[host, '結果']]);
  await openChat(host);
  await checkOverlap([[host, '結果']], { expanded: true });
  await host.stroke('Escape');
  const kept = (await host.received('chat:message')).length;
  check((await host.exists('chat-recent')) && !(await watcher.exists('chat')), '結果畫面有聊天，觀眾沒有');
  await openChat(host);
  const history = (await chatLines(host)).length;
  await host.stroke('Escape');
  await host.press('再來一局');
  await guest.press('再來一局');
  for (const page of [host, guest]) await K.waitPlaying(page);
  await openChat(host);
  const after3 = await chatLines(host);
  check(after3.length === history && history > 5, `再來一局保留對話（之前 ${history} 則，之後 ${after3.length} 則，收到過 ${kept} 則）`);
  check(await host.ev(`document.querySelector('[data-testid="hide-spectators"]').checked`), '隱藏開關保留');
  await host.stroke('Escape');

  console.log('對手換人');
  await guest.go('about:blank');
  await host.has('等待新的對手', 30000);
  const next = await browser.open('next');
  await K.joinRoom(next, url, room);
  for (const page of [host, next]) await K.waitPlaying(page);
  await openChat(host);
  check((await chatLines(host)).length === 0, '換對手後對話清空');
  check(!(await host.ev(`document.querySelector('[data-testid="hide-spectators"]').checked`)), '隱藏開關也清掉');

  for (const page of [host, watcher, next]) {
    const errors = await page.ev('__errs');
    check(errors.length === 0, `${page.name} console ${errors.slice(0, 3).join(' / ') || '乾淨'}`);
    check((await page.ev('__alerts')).length === 0, `${page.name} 沒有跳出提示`);
  }
}, browser.close);
