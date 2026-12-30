// 登入、暱稱、勾勾、登出、刪除帳號、戰績與個人頁面的實機檢查。Google 是假的：本腳本自己啟動假 Google 與 wrangler，
// 設定全是假的，不會讀 cloudflare/.dev.vars，也不會連到真的 Google。
//   node playtest/account.mjs                 Worker 與 Pages 各跑一次
//   node playtest/account.mjs --mode pages    只跑其中一個（dev 或 pages）
//   node playtest/account.mjs --part stale    只跑其中一段：full、stale（舊分頁刪除）、double（連點）、cleared（清空暱稱）

import { execFileSync } from 'node:child_process';
import { startFakeGoogle } from '../cloudflare/test/helpers/fakeGoogle.js';
import { ROOT, getFreePort, startWrangler } from '../cloudflare/test/helpers/wrangler.js';
import * as K from './lib.mjs';

const { check, sleep } = K;
const options = K.readOptions({ mode: { type: 'string', default: 'dev,pages' }, part: { type: 'string', default: 'full,stale,double,cleared' } });
const { out, W, H } = options;
const [LONG, OTHER] = K.FULL_NAMES;
const PITCH = { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 };
const NARROW = 800;

const rect = (page, selector) =>
  page.ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r && [r.left, r.top, r.right, r.bottom].map(Math.round); })()`);
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const badges = (page, scope = 'body') => page.ev(`document.querySelectorAll('${scope} [aria-label="已登入"]').length`);
// 名字有沒有被截成「…」
const truncated = (page, testId) =>
  page.ev(`[...document.querySelectorAll('[data-testid="${testId}"] span')].filter((el) => getComputedStyle(el).textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth).map((el) => el.textContent)`);
const appears = (page, testId) => page.until(`!!document.querySelector('[data-testid="${testId}"]')`, 30000);
const home = async (page, url) => {
  await page.go(url);
  await page.has('已連上伺服器', 60000);
};

// 右上角的按鈕不可蓋住首頁的任何內容
async function checkCorner(page, stage) {
  const corner = await rect(page, '[data-testid="account"], [data-testid="google-login"]');
  const hits = await page.ev(`(() => {
    const c = document.querySelector('[data-testid="account"], [data-testid="google-login"]');
    const a = c.getBoundingClientRect();
    return [...document.querySelectorAll('h1, p, input, button, section, a')].filter((el) => el !== c && !c.contains(el) && !el.contains(c)).filter((el) => {
      // 量文字本身的範圍，置中的區塊元素整列都是它的框
      const range = document.createRange();
      range.selectNodeContents(el);
      const b = el.matches('h1, p') ? range.getBoundingClientRect() : el.getBoundingClientRect();
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    }).map((el) => el.textContent.slice(0, 12) || el.tagName);
  })()`);
  check(corner && hits.length === 0, `${stage}：右上角 ${JSON.stringify(corner)} ${hits.length ? `蓋住 ${hits.join('、')}` : '沒有遮住東西'}`);
  check(await K.fitsWindow(page), `${stage}：內容沒有超出視窗`);
}

const totals = (page) => page.ev(`[...document.querySelector('[data-testid="totals"]').children].map((el) => el.firstChild.textContent).join(' ')`);
const recent = (page) => page.ev(`[...document.querySelectorAll('[data-testid="recent"] li')].map((li) => [...li.children].map((el) => el.textContent).join(' '))`);
const stored = (page) => page.ev(`localStorage.getItem('baseball:nickname')`);
const nickname = (page) => page.ev(`document.querySelector('[data-testid="nickname"]').value`);

async function clickLogin(page) {
  const point = await rect(page, '[data-testid="google-login"]');
  await page.click((point[0] + point[2]) / 2, (point[1] + point[3]) / 2);
}

// 帳號有暱稱的人開邀請連結會直接進場；訪客要先過暱稱小畫面
async function accept(page, url, room) {
  if (await page.exists('account')) await page.go(`${url}?room=${room}`);
  else await K.joinRoom(page, url, room);
}

/** 開房、加入、打完一場。hit 時房主在下半局第一球打安打 */
async function match(url, host, guest, { hit = false } = {}) {
  await home(host, url);
  const { room } = await K.createRoom(host, url);
  await accept(guest, url, room);
  for (const page of [host, guest]) await K.waitPlaying(page);
  await playOut(host, guest, hit);
  for (const page of [host, guest]) await page.has('再來一局', 30000);
}

async function login(page, google, sub) {
  google.sub = sub;
  await appears(page, 'google-login');
  await clickLogin(page);
  await appears(page, 'account');
  await page.has('已連上伺服器', 60000);
}

async function setName(page, name) {
  await K.typeName(page, name);
  await page.ev(`document.querySelector('[data-testid="nickname"]').blur()`);
  await page.until(`document.querySelector('[data-testid="account"]').textContent.includes(${JSON.stringify(name)})`);
}

const openProfile = async (page) => {
  await appears(page, 'account'); // 結果畫面按「回首頁」會重新載入
  await page.press('個人頁面');
  await appears(page, 'profile');
};

/** 直接送投球訊息打完一場（上下半局各九球）；打者的網頁會自己回應沒揮棒 */
async function playOut(host, guest, hit = false) {
  for (const pitcher of [host, guest]) {
    const scores = hit && pitcher === guest; // 房主打擊的半局
    for (let i = 0; i < (scores ? 10 : 9); i += 1) {
      await pitcher.until(`document.body.innerText.includes('移動滑鼠瞄準')`, 30000);
      const before = await pitcher.count('count:update');
      const incoming = scores && i === 0 ? await host.count('pitch:incoming') : null;
      await pitcher.send(PITCH);
      if (incoming !== null) {
        await host.waitCount('pitch:incoming', incoming, 30000);
        await host.send({ type: 'swing:attempt', timing: 1, directionX: 0, directionY: 0, power: 1 });
      }
      await pitcher.waitCount('count:update', before, 30000);
    }
  }
}

const session = async (page, url) => {
  const { result } = await page.cdp('Network.getCookies', { urls: [url] });
  return result.cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
};

/** 不開瀏覽器，用兩條帶 cookie 的連線打完指定場數（同一個房間再來一局） */
async function bulk(url, cookies, games) {
  const open = (cookie) => new Promise((resolve) => {
    const ws = new WebSocket(`${url.replace('http', 'ws')}ws`, { headers: { Origin: url.slice(0, -1), Cookie: cookie } });
    const queue = [];
    const waiters = [];
    const client = {
      send: (type, payload) => ws.send(JSON.stringify({ type, ...payload })),
      close: () => ws.close(),
      async until(type) {
        for (;;) {
          const next = queue.shift() ?? (await new Promise((done) => waiters.push(done)));
          if (next.type === type) return next;
        }
      },
    };
    ws.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'heartbeat') {
        ws.send(data);
        resolve(client);
      } else if (waiters.length) waiters.shift()(message);
      else queue.push(message);
    };
  });
  const players = await Promise.all(cookies.map(open));
  const [host, guest] = players;
  for (const player of players) player.send('player:loaded');
  host.send('room:create');
  guest.send('room:join', { roomId: (await host.until('room:created')).roomId });
  for (let game = 0; game < games; game += 1) {
    if (game > 0) for (const player of players) player.send('room:rematch');
    for (const player of players) await player.until('game:ready');
    for (const [pitcher, batter] of [[host, guest], [guest, host]]) {
      for (let i = 0; i < 9; i += 1) {
        const { type, ...pitch } = PITCH;
        pitcher.send(type, pitch);
        await batter.until('pitch:incoming');
        batter.send('pitch:no_swing');
        await Promise.all(players.map((player) => player.until('count:update')));
        await sleep(120); // 不超過伺服器的訊息頻率上限
      }
    }
    for (const player of players) await player.until('game:over');
  }
  for (const player of players) player.close();
}

const center = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
const buttonRect = (page, label) =>
  page.ev(`(() => { const r = [...document.querySelectorAll('button')].find((el) => el.textContent === ${JSON.stringify(label)})?.getBoundingClientRect(); return r && [r.left, r.top, r.right, r.bottom]; })()`);

/** 真的雙擊：第二下的 clickCount 是 2 */
async function doubleClick(page, x, y, gap = 120) {
  await page.click(x, y);
  await sleep(gap);
  await page.mouse('mouseMoved', x, y);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 2 });
  }
}

async function clearName(page) {
  await K.typeName(page, ' ');
  await page.ev(`document.querySelector('[data-testid="nickname"]').blur()`);
  await sleep(500);
}

// 以下三段是實機測試發現過的問題，各自獨立
const freshName = async (browser, google, url, sub) => {
  const page = await browser.open(`查${sub}`, { isolated: true });
  await home(page, url);
  await login(page, google, sub);
  return nickname(page);
};

/** 舊分頁的個人頁面按刪除：兩個分頁共用 cookie */
async function staleTab(browser, google, url, shot) {
  const fresh = (sub) => freshName(browser, google, url, sub);
  const [t1, t2] = [await browser.open('分頁甲'), await browser.open('分頁乙')];
  await home(t1, url);
  await login(t1, google, 'sub-old-a');
  await setName(t1, '帳號甲');
  await home(t2, url);
  const logoutOn = async (page) => {
    await openProfile(page);
    await sleep(1100); // 剛打開的 1 秒內不能按
    await page.press('登出');
    await appears(page, 'google-login');
    await page.has('已連上伺服器', 60000);
  };
  const deleteOn = async (page) => {
    await openProfile(page);
    await page.press('刪除帳號');
    await page.ev('window.__before = true');
    await page.press('確定刪除');
    // 刪掉了會回到訪客，被拒絕則仍是登入中；兩種都是整頁重新載入
    await page.until('!window.__before && !!document.querySelector(\'[data-testid="account"], [data-testid="google-login"]\')', 30000);
    await page.has('已連上伺服器', 60000);
  };
  await logoutOn(t1);
  await login(t1, google, 'sub-old-b');
  await setName(t1, '帳號乙');
  await deleteOn(t2);
  check((await t2.text()).includes('這次沒有刪除任何帳號'), '舊分頁（畫面是甲、登入的是乙）按刪除：說明沒有刪除');
  await shot(t2, '22-stale-tab');
  check((await fresh('sub-old-b')) === '帳號乙', '乙沒有被刪掉');
  check((await fresh('sub-old-a')) === '帳號甲', '甲沒有被刪掉');

  // 舊分頁登入中、另一個分頁只登出
  await home(t1, url); // 乙
  await home(t2, url);
  await logoutOn(t1);
  await deleteOn(t2);
  check((await t2.text()).includes('這次沒有刪除任何帳號'), '另一個分頁登出後按刪除：不可看起來像刪成功');

  // 連點「確定刪除」：刪掉而且不誤報沒有刪除
  await login(t2, google, 'sub-old-b');
  await openProfile(t2);
  await t2.press('刪除帳號');
  await doubleClick(t2, ...center(await buttonRect(t2, '確定刪除')), 30);
  await appears(t2, 'google-login');
  await t2.has('已連上伺服器', 60000);
  check(!(await t2.text()).includes('沒有刪除') && (await fresh('sub-old-b')) === '', '連點「確定刪除」：帳號刪掉，沒有誤報');

}

/** 連點右上角「個人頁面」：它和個人頁面的「登出」有重疊 */
async function doubleClickCorner(browser, google, url) {
  for (const [width, height] of [[W, H], [NARROW, 600]]) {
    const page = await browser.open(`連點${width}`, { isolated: true, W: width, H: height });
    await home(page, url);
    await login(page, google, `sub-dbl-${width}`);
    for (const name of ['阿明', LONG]) {
      await setName(page, name);
      const corner = await rect(page, '[data-testid="account"]');
      await openProfile(page);
      const out = await buttonRect(page, '登出');
      const both = [Math.max(corner[0], out[0]), Math.max(corner[1], out[1]), Math.min(corner[2], out[2]), Math.min(corner[3], out[3])];
      await page.press('回首頁');
      if (!(both[0] < both[2] && both[1] < both[3])) {
        console.log(`  ${width} 寬「${name}」：兩個按鈕沒有重疊`);
        continue;
      }
      await doubleClick(page, ...center(both));
      await sleep(1500);
      const stayed = await page.exists('profile'); // 登出會整頁重新載入，個人頁面不會留著
      check(stayed, `${width} 寬「${name}」在重疊處連點「個人頁面」：留在個人頁面，沒有登出`);
      if (stayed) {
        await page.press('回首頁');
      } else {
        await page.has('已連上伺服器', 60000);
        await login(page, google, `sub-dbl-${width}`);
      }
    }
    await openProfile(page);
    await sleep(1100);
    await page.press('登出');
    await appears(page, 'google-login');
    check(true, `${width} 寬：打開 1 秒後按得到「登出」`);
  }

}

/** 登入者清空暱稱後重新整理、換一台電腦登入 */
async function clearedName(browser, google, url, shot) {
  const fresh = (sub) => freshName(browser, google, url, sub);
  const owner = await browser.open('清空者', { isolated: true });
  await home(owner, url);
  await K.typeName(owner, '舊名');
  await login(owner, google, 'sub-clear');
  await setName(owner, '新名字');
  await clearName(owner);
  await home(owner, url);
  await appears(owner, 'account');
  check((await nickname(owner)) === '', `清空後重新整理仍是空的（欄位「${await nickname(owner)}」）`);
  const other = await browser.open('另一台', { isolated: true });
  await home(other, url);
  await K.typeName(other, '別台舊名');
  await login(other, google, 'sub-clear');
  check((await nickname(other)) === '' && (await other.sent('player:set_name')).length === 0, `另一個有舊名字的瀏覽器登入同一個帳號，仍是空的（欄位「${await nickname(other)}」）`);
  await shot(other, '23-cleared');
  await setName(other, '再取一個');
  check((await fresh('sub-clear')) === '再取一個', '清空後可以再取新名字');
}

const REGRESSIONS = { stale: staleTab, double: doubleClickCorner, cleared: clearedName };

async function scenario(mode, part) {
  console.log(`--- ${mode} ${part} ---`);
  const google = await startFakeGoogle();
  const port = await getFreePort();
  const url = `http://localhost:${port}/`;
  // 全部的分頁與連線都來自同一個位址
  const server = await startWrangler(mode, { port, env: { ...google.env(`http://localhost:${port}`), MAX_CONNECTIONS_PER_ADDRESS: 150 } });
  const browser = await K.launch(options);
  const shot = (page, name) => page.shot(`${mode}-${name}`);
  try {
    if (part !== 'full') return await REGRESSIONS[part](browser, google, url, shot);
    // 訪客
    const visitor = await browser.open('訪客', { isolated: true });
    await home(visitor, url);
    await appears(visitor, 'google-login');
    await checkCorner(visitor, `${W}x${H} 沒登入`);
    await shot(visitor, '01-home-guest');

    // 兩個人登入、取最長的名字
    const a = await browser.open('甲', { isolated: true });
    const b = await browser.open('乙', { isolated: true });
    for (const page of [a, b]) await home(page, url);
    const listBefore = await rect(a, '[data-testid="public-rooms"]');
    await login(a, google, 'sub-a');
    check((await a.ev('location.pathname + location.search')) === '/', '登入後回到首頁，網址沒有多餘的參數');
    check(JSON.stringify(await rect(a, '[data-testid="public-rooms"]')) === JSON.stringify(listBefore), '登入後公開房間列表沒有移位');
    await setName(a, LONG);
    await a.has('暱稱會跟著帳號');
    await checkCorner(a, `${W}x${H} 登入後（12 個全形字）`);
    await shot(a, '02-home-account');
    await openProfile(a);
    await a.has('還沒有計入戰績的比賽', 15000);
    check((await totals(a)) === '0 0 0 0 － 0：0' && (await K.fitsWindow(a)), `空白的個人頁面：總計 ${await totals(a)}`);
    await shot(a, '02b-profile-empty');
    await a.press('回首頁');
    await login(b, google, 'sub-b');
    await setName(b, OTHER);

    const narrow = await browser.open('窄畫面', { isolated: true, W: NARROW, H: 600 });
    await home(narrow, url);
    await checkCorner(narrow, `${NARROW}x600 沒登入`);
    await shot(narrow, '03-home-guest-800');
    await login(narrow, google, 'sub-a');
    await narrow.has(LONG);
    await checkCorner(narrow, `${NARROW}x600 登入後（12 個全形字）`);
    await shot(narrow, '04-home-account-800');
    check(true, '另一個瀏覽器登入同一個帳號，欄位帶出帳號的暱稱');

    // 公開房間與觀戰
    const { watchUrl } = await K.createRoom(a, url, { spectate: true, isPublic: true });
    await visitor.until(`document.querySelector('[data-testid="public-rooms"]').innerText.includes('${LONG}')`);
    check((await badges(visitor, '[data-testid="public-rooms"]')) === 1, '公開房間列表的房主有勾勾');
    await shot(visitor, '05-list-waiting');
    const watcher = await browser.open('觀眾', { url: watchUrl });
    await watcher.has('還沒開始', 60000);
    const room = (await a.received('room:created'))[0].roomId;
    await b.go(`${url}?room=${room}`);
    for (const page of [a, b, watcher]) await K.waitPlaying(page);
    check((await b.count('room:created')) === 0 && !(await b.exists('invite')), '已有暱稱的登入者開邀請連結直接加入');
    await sleep(800);
    for (const [page, count] of [[a, 1], [b, 1], [watcher, 2]]) {
      check((await badges(page, '[data-testid="scoreboard"]')) === count, `記分板 ${page.name} 有 ${count} 個勾勾`);
      check((await truncated(page, 'scoreboard')).length === 0, `記分板 ${page.name} 的名字沒有被截斷`);
      await shot(page, `06-scoreboard-${page.name}`);
    }
    await visitor.until(`document.querySelector('[data-testid="public-rooms"]').innerText.includes('${OTHER}')`);
    check((await badges(visitor, '[data-testid="public-rooms"]')) === 2, '比賽中的列表雙方都有勾勾');
    check((await truncated(visitor, 'public-rooms')).length === 0, '列表裡兩個 12 全形字的名字加勾勾沒有被截斷');
    await shot(visitor, '07-list-playing');

    await playOut(a, b);
    for (const page of [a, b, watcher]) await page.has(page === watcher ? '回大廳' : '再來一局', 30000);
    for (const [page, count] of [[a, 1], [b, 1], [watcher, 2]]) {
      check((await badges(page)) === count, `結束畫面 ${page.name} 有 ${count} 個勾勾`);
      await shot(page, `08-gameover-${page.name}`);
    }

    // 邀請小畫面：訪客名字空白的人，登入後回到同一個邀請
    const host = await browser.open('房主', { isolated: true });
    const { room: inviteRoom } = await K.createRoom(host, url);
    const invited = await browser.open('受邀者', { isolated: true });
    await invited.go(`${url}?room=${inviteRoom}`);
    await appears(invited, 'invite');
    await appears(invited, 'google-login');
    await shot(invited, '09-invite-guest');
    google.sub = 'sub-invited';
    const loginRect = await rect(invited, '[data-testid="google-login"]');
    await invited.click((loginRect[0] + loginRect[2]) / 2, (loginRect[1] + loginRect[3]) / 2);
    await appears(invited, 'account');
    check(await invited.exists('invite'), '登入後回到同一個邀請小畫面');
    check((await invited.ev('location.search')) === `?room=${inviteRoom}`, '邀請代碼還在');
    await invited.has('已連上伺服器', 60000);
    await shot(invited, '10-invite-account');
    await invited.press('加入比賽');
    await K.waitPlaying(invited);
    check(true, '登入後加入邀請的比賽');

    // 帳號已經有暱稱、這個瀏覽器沒玩過：在邀請小畫面登入後不必再按，直接進場
    const second = await browser.open('房主二', { isolated: true });
    const { room: secondRoom } = await K.createRoom(second, url);
    const returning = await browser.open('回訪者', { isolated: true });
    await returning.go(`${url}?room=${secondRoom}`);
    await appears(returning, 'google-login');
    google.sub = 'sub-b';
    const returnRect = await rect(returning, '[data-testid="google-login"]');
    await returning.click((returnRect[0] + returnRect[2]) / 2, (returnRect[1] + returnRect[3]) / 2);
    await K.waitPlaying(returning);
    check((await returning.sent('room:join')).length === 1 && (await returning.sent('player:set_name')).length === 0, '帳號有暱稱的人從邀請登入後直接加入，不送瀏覽器裡的名字');
    check((await badges(returning, '[data-testid="scoreboard"]')) === 0, '對手是訪客時沒有勾勾');

    // 取消登入
    const cancel = await browser.open('取消', { isolated: true });
    await home(cancel, url);
    google.mode = 'cancel';
    await appears(cancel, 'google-login');
    const cancelRect = await rect(cancel, '[data-testid="google-login"]');
    await cancel.click((cancelRect[0] + cancelRect[2]) / 2, (cancelRect[1] + cancelRect[3]) / 2);
    await cancel.has('登入沒有完成', 30000);
    check((await cancel.ev('location.search')) === '', '取消登入後回首頁顯示說明，網址沒有多餘的參數');
    await shot(cancel, '11-login-failed');
    google.mode = 'ok';

    // 邀請小畫面按登入後，在 Google 的頁面按瀏覽器的上一頁：邀請還在
    const third = await browser.open('房主三', { isolated: true });
    const { room: thirdRoom } = await K.createRoom(third, url);
    const back = await browser.open('按上一頁', { isolated: true });
    await back.go(`${url}?room=${thirdRoom}`);
    await appears(back, 'google-login');
    google.mode = 'page';
    await clickLogin(back);
    await back.until(`!!document.querySelector('#fake-google')`, 30000);
    await back.ev('history.back()');
    await appears(back, 'invite');
    await back.has('已連上伺服器', 60000);
    check(!(await back.text()).includes('連線已中斷'), '按上一頁回來：邀請還在，沒有顯示連線中斷');
    await back.press('加入比賽');
    await K.waitPlaying(back);
    check((await third.count('game:ready')) === 1, '按上一頁回來後仍能加入那一場');
    google.mode = 'ok';

    // 中途離開、訪客對手、同一帳號兩個分頁都不記
    await third.go(`${url}privacy.html`);
    await home(a, url);
    await openProfile(a);
    await appears(a, 'recent');
    check((await totals(a)).startsWith('1 0 0 1 '), `甲打完一場（和局）後總計 ${await totals(a)}`);
    await a.press('回首頁');
    const [guestHost, guest] = [await browser.open('登入房主', { isolated: true }), await browser.open('訪客對手', { isolated: true })];
    await home(guestHost, url);
    await login(guestHost, google, 'sub-a');
    await match(url, guestHost, guest);
    const [left, leaver] = [await browser.open('留下的人', { isolated: true }), await browser.open('中離的人', { isolated: true })];
    for (const [page, sub] of [[left, 'sub-a'], [leaver, 'sub-b']]) {
      await home(page, url);
      await login(page, google, sub);
    }
    const { room: leftRoom } = await K.createRoom(left, url);
    await accept(leaver, url, leftRoom);
    for (const page of [left, leaver]) await K.waitPlaying(page);
    await left.until(`document.body.innerText.includes('移動滑鼠瞄準')`, 30000);
    await left.send(PITCH);
    await left.waitCount('count:update', 0, 30000);
    await leaver.go(`${url}privacy.html`);
    await left.until(`__alerts.includes('對手已斷線')`, 30000);
    const twin = [await browser.open('分頁一', { isolated: true }), await browser.open('分頁二', { isolated: true })];
    for (const page of twin) {
      await home(page, url);
      await login(page, google, 'sub-a');
    }
    await match(url, ...twin);
    await home(a, url);
    await openProfile(a);
    await appears(a, 'recent');
    const [mine, rows] = [await totals(a), await recent(a)];
    check(mine.startsWith('1 ') && rows.length === 1, `訪客對手、中離、同一帳號都沒有增加：${mine}`);
    await a.press('回首頁');

    // 再打一場（回首頁再打開要看到新的），兩邊的個人頁面對照
    const [c, d] = [await browser.open('甲再', { isolated: true }), await browser.open('乙再', { isolated: true })];
    for (const [page, sub] of [[c, 'sub-a'], [d, 'sub-b']]) {
      await home(page, url);
      await login(page, google, sub);
    }
    await openProfile(c);
    await appears(c, 'recent');
    await c.press('回首頁');
    await match(url, c, d);
    for (const page of [c, d]) await page.press('再來一局');
    await playOut(c, d);
    for (const page of [c, d]) await page.has('再來一局', 30000);
    const seen = [];
    for (const page of [c, d]) {
      await page.press('回首頁');
      await openProfile(page);
      await appears(page, 'recent');
      seen.push({ totals: await totals(page), rows: await recent(page) });
    }
    check(seen[0].rows.length === 3 && seen[1].rows.length === 3, `再來一局各記一次：${seen.map((s) => s.rows.length)} 場`);
    check(seen[0].rows.every((row) => row.includes(OTHER)) && seen[1].rows.every((row) => row.includes(LONG)), '對手的名字正確');
    await shot(c, '15-profile-records');

    // 一方打出安打的一場：勝敗相反、比分對調
    await c.press('回首頁');
    await d.press('回首頁');
    await match(url, c, d, { hit: true });
    for (const page of [c, d]) await home(page, url);
    const last = [];
    for (const page of [c, d]) {
      await openProfile(page);
      await appears(page, 'recent');
      last.push((await recent(page))[0]);
    }
    const [mineLast, theirLast] = last.map((row) => row.match(/(勝|敗|和)\s*(\d+)：(\d+)/));
    check(mineLast[1] !== '和' && mineLast[1] !== theirLast[1] && mineLast[2] === theirLast[3] && mineLast[3] === theirLast[2], `勝敗相反、比分對調：${last.join(' ／ ')}`);

    // 打滿 20 場以上：列表在自己的框裡捲動，登出與刪除留在視窗內
    // 畫面上一場一場打太久，其餘用兩條帶登入 cookie 的連線直接打
    await bulk(url, [await session(c, url), await session(d, url)], 18);
    for (const [width, height] of [[W, H], [NARROW, 600]]) {
      const page = await browser.open(`滿的${width}`, { isolated: true, W: width, H: height });
      await home(page, url);
      await login(page, google, 'sub-a');
      await openProfile(page);
      await appears(page, 'recent');
      const list = await page.ev(`(() => { const el = document.querySelector('[data-testid="recent"]'); return [el.children.length, el.scrollHeight > el.clientHeight]; })()`);
      check(list[0] === 20 && list[1], `${width}x${height}：20 場，列表可以捲動`);
      const visible = await page.ev(`['登出', '刪除帳號'].every((label) => { const b = [...document.querySelectorAll('button')].find((el) => el.textContent === label).getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.right <= innerWidth; })`);
      check(visible && (await K.fitsWindow(page)), `${width}x${height}：登出與刪除在視窗內`);
      check((await truncated(page, 'recent')).length === 0, `${width}x${height}：12 個全形字的對手名字放得下`);
      await shot(page, `16-profile-full-${width}`);
    }

    // 讀不到與連不上
    const flaky = await browser.open('讀不到', { isolated: true });
    await home(flaky, url);
    await login(flaky, google, 'sub-a');
    await flaky.ev(`window.__send = WebSocket.prototype.send; WebSocket.prototype.send = function (data) { if (!String(data).includes('account:profile')) window.__send.call(this, data); }`);
    await openProfile(flaky);
    await flaky.has('讀取中');
    await shot(flaky, '17-profile-loading');
    await flaky.has('讀不到戰績', 15000);
    await shot(flaky, '18-profile-failed');
    await flaky.ev('WebSocket.prototype.send = window.__send');
    await flaky.press('再試一次');
    await appears(flaky, 'recent');
    // 斷線時個人頁面留著，顯示連不上；重新連上後自己再要一次。畫面可能一閃而過，用觀察器記下
    await flaky.ev(`window.__sawOffline = false; new MutationObserver(() => { if (document.body.innerText.includes('連不上伺服器')) window.__sawOffline = true; }).observe(document.body, { subtree: true, childList: true, characterData: true })`);
    const asked = (await flaky.sent('account:profile')).length;
    await flaky.ev('__ws.close()');
    await flaky.waitCount('account:profile', 1, 60000); // 第二次回覆
    await appears(flaky, 'recent');
    check(await flaky.ev('window.__sawOffline'), '斷線時個人頁面顯示連不上伺服器');
    check((await flaky.sent('account:profile')).length > asked && (await recent(flaky)).length === 20, '重新連上後自己再要一次資料');

    // 個人頁面、登出、刪除
    await home(a, url);
    await openProfile(a);
    check((await badges(a, '[data-testid="profile"]')) === 1, '個人頁面有名字與勾勾');
    await shot(a, '12-profile');
    await a.press('回首頁');
    await a.has('建立房間');
    await openProfile(a);
    await a.ev('window.__marker = 1');
    await sleep(1100);
    await a.press('登出');
    await appears(a, 'google-login');
    await a.has('已連上伺服器', 60000);
    check(!(await a.exists('account')), '登出後回到訪客');
    check((await stored(a)) === null && (await nickname(a)) === '', '登入中取名、建立房間後登出，瀏覽器沒有留下帳號的暱稱');
    // 登出後按上一頁（可能走上一頁快取）
    await a.ev('history.back()');
    await sleep(1500);
    await a.has('已連上伺服器', 60000);
    console.log((await a.ev('window.__marker === 1')) ? '  （上一頁走了快取）' : '  （上一頁是重新載入）');
    check((await nickname(a)) === '' && (await stored(a)) === null && !(await a.exists('profile')) && !(await a.exists('account')), '登出後按上一頁：沒有帳號的暱稱，也沒有個人頁面');
    await shot(a, '20-back-after-logout');
    await a.press('建立房間');
    await a.waitCount('room:created', 0, 30000);
    check((await stored(a)) === null && (await a.sent('player:set_name')).every((m) => m.name !== LONG), '之後建立房間也沒有把帳號的暱稱寫進瀏覽器或送出');
    await home(a, url);
    // 同一件事走上一頁快取：離開登入中的個人頁面，cookie 失效（例如在另一個分頁登出），再按上一頁
    await login(a, google, 'sub-a');
    await openProfile(a);
    await a.ev('window.__marker = 2');
    await a.go(`${url}favicon.ico`);
    await sleep(500);
    await a.cdp('Network.deleteCookies', { name: '__Host-session', url: url.replace('http:', 'https:') });
    check(!(await session(a, url)).includes('__Host-session'), '登入的 cookie 已清掉');
    await a.ev('history.back()');
    await sleep(1500);
    check(await a.ev('window.__marker === 2'), '這次的上一頁走了快取');
    await appears(a, 'google-login');
    await a.has('已連上伺服器', 60000);
    check((await nickname(a)) === '' && (await stored(a)) === null && !(await a.exists('profile')), '快取還原後變成訪客：沒有帳號的暱稱，個人頁面也不在');
    await shot(a, '21-bfcache-guest');
    await a.press('建立房間');
    await a.waitCount('room:created', 0, 30000);
    check((await stored(a)) === null && (await a.sent('player:set_name')).every((m) => m.name !== LONG), '快取還原後建立房間，沒有把帳號的暱稱寫進瀏覽器或送出');
    await home(a, url);
    await login(a, google, 'sub-a');
    check((await a.ev(`document.querySelector('[data-testid="nickname"]').value`)) === LONG, '再次登入帶回帳號的暱稱');

    await openProfile(a);
    await a.press('刪除帳號');
    await appears(a, 'delete-confirm');
    await shot(a, '13-profile-delete');
    await a.press('取消');
    check(!(await a.exists('delete-confirm')), '取消後不刪除');
    await a.press('刪除帳號');
    await a.press('確定刪除');
    await appears(a, 'google-login');
    await a.has('已連上伺服器', 60000);
    check(!(await a.exists('account')), '刪除後回到訪客');
    await home(d, url);
    await openProfile(d);
    await appears(d, 'recent');
    check((await recent(d)).every((row) => row.includes('已刪除的玩家')), '對手刪除帳號後顯示「已刪除的玩家」');
    await shot(d, '19-profile-deleted-opponent');
    // 另一個分頁的舊 cookie 也只是訪客
    await home(narrow, url);
    await appears(narrow, 'google-login');
    check(true, '另一個瀏覽器的舊 cookie 也變成訪客');

    await a.go(`${url}privacy.html`);
    await a.has('隱私權政策');
    await a.until(`!!document.querySelector('a[href^="mailto:"]')`);
    await shot(a, '14-privacy');

    for (const page of [visitor, a, b, watcher, host, invited, second, returning, cancel, narrow]) {
      const errors = await page.ev('[...(window.__errs ?? []), ...(window.__alerts ?? [])]');
      if (errors.length) check(false, `${page.name} console：${errors.join(' / ')}`);
    }
  } finally {
    await browser.close();
    await server.stop();
    await google.stop();
  }
}

await K.run(async () => {
  execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'pipe' });
  for (const mode of options.mode.split(',')) for (const part of options.part.split(',')) await scenario(mode, part);
});
console.log('截圖：', out);
