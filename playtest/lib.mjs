// playtest/lib.mjs
// 實機測試共用工具：用無頭 Chrome 開真正的網頁，以真實滑鼠事件操作。只用 Node.js 內建功能，不需要安裝套件。
// 球的飛行時間、好球帶與球種都從 client/src 取值，遊戲改參數時測試會跟著變。

import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join as joinPath, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { PITCH_MENU } from '../client/src/pitcher/pitchMenu.js';
import { getFlightTime } from '../client/src/scene/pitchPath.js';
import { PITCH_WINDUP_SEC } from '../client/src/scene/pitchTiming.js';
import { STRIKE_ZONE } from '../client/src/scene/strikeZone.js';

export const PITCH_TYPES = PITCH_MENU.map((item) => item.type);
/** 最長的暱稱：12 個全形字 */
export const FULL_NAMES = ['一二三四五六七八九十甲乙', '壹貳參肆伍陸柒捌玖拾丙丁'];

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export const sleep = (ms) => new Promise((done) => setTimeout(done, Math.max(ms, 0)));
/** 與頁面共用的時鐘（毫秒） */
export const now = () => performance.timeOrigin + performance.now();

// ---- 參數與輸出 ----

/** 讀取命令列參數。各腳本共用 --url、--size、--port、--out，其餘由 extra 定義。 */
export function readOptions(extra = {}) {
  const { values } = parseArgs({
    options: {
      url: { type: 'string', default: 'http://localhost:8293/' }, // cloudflare/ 的 npm run dev
      size: { type: 'string', default: '1024x600' },
      port: { type: 'string', default: '9480' }, // 無頭 Chrome 的偵錯連接埠，同時跑多個腳本時要錯開
      out: { type: 'string' },
      ...extra,
    },
  });
  const [W, H] = values.size.split('x').map(Number);
  if (!(W > 0 && H > 0)) throw new Error('--size 的格式是 1024x600');
  const url = new URL(values.url).href;
  return { ...values, url, port: Number(values.port), W, H, out: prepareOutput(values.out) };
}

// 截圖與訊息紀錄含有房間代碼，repo 是公開的，所以不可放進任何 git 資料夾（包含其他 worktree）
function prepareOutput(out) {
  const dir = out ? resolve(out) : mkdtempSync(joinPath(tmpdir(), 'baseball-playtest-'));
  mkdirSync(dir, { recursive: true });
  if (spawnSync('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree']).status === 0) {
    throw new Error(`--out 要指定 repo 以外的資料夾：${dir}`);
  }
  console.log('輸出：', dir);
  return dir;
}

export const writeLine = (dir, file, value) => appendFileSync(joinPath(dir, file), `${JSON.stringify(value)}\n`);

// ---- 檢查 ----

let failed = 0;
export function check(condition, message) {
  if (!condition) failed += 1;
  console.log(`${condition ? '  通過 ' : '  失敗 '} ${message}`);
  return Boolean(condition);
}

/** 執行整個腳本；結束時印出失敗數，有失敗時結束代碼為 1 */
export async function run(main, cleanup) {
  try {
    await main();
  } catch (error) {
    failed += 1;
    console.log('  中斷 ', error.message);
  } finally {
    await cleanup?.();
  }
  console.log(`失敗 ${failed}`);
  process.exit(failed ? 1 : 0);
}

// ---- 頁面內的紀錄 ----
// __recv：收到的訊息 [時間, 內容, 原文]（不含心跳）；__sent：送出的訊息 [時間, 內容]
// __frames：每一格 [時間, 空中的球數, 手上的球數, 鏡頭 fov]；__errs：console 的錯誤與警告；__alerts：alert 的文字
const HOOK = `(() => {
  const now = () => performance.timeOrigin + performance.now();
  // 同一個 Chrome 的分頁共用 localStorage，暱稱會互相帶入。改用每個分頁各自的 sessionStorage，
  // 新分頁就等於沒玩過的瀏覽器，同一個分頁再開網址等於第二次進來
  try {
    Object.defineProperty(window, 'localStorage', { configurable: true, value: window.sessionStorage });
  } catch {}
  Object.assign(window, { __recv: [], __sent: [], __socks: [], __errs: [], __alerts: [], __frames: [] });
  window.alert = (text) => __alerts.push(text);
  addEventListener('error', (e) => __errs.push(e.message));
  addEventListener('unhandledrejection', (e) => __errs.push('rejection ' + e.reason));
  for (const level of ['error', 'warn']) {
    const original = console[level];
    console[level] = (...args) => {
      __errs.push(level + ' ' + args.map(String).join(' ').slice(0, 300));
      original(...args);
    };
  }

  const NativeSocket = window.WebSocket;
  window.WebSocket = class extends NativeSocket {
    constructor(...args) {
      super(...args);
      __socks.push(this);
      window.__ws = this;
      this.addEventListener('message', (e) => {
        const message = JSON.parse(e.data);
        if (message.type !== 'heartbeat') __recv.push([now(), message, e.data]);
      });
    }
    send(data) {
      const message = JSON.parse(data);
      if (message.type !== 'heartbeat') __sent.push([now(), message]);
      super.send(data);
    }
  };

  // three.js 建立 renderer 時會通知 __THREE_DEVTOOLS__，藉此取得場景並逐格數球。
  // 球以半徑辨識：投出與手上的球 0.075 公尺，球場鏡頭中打出去的球 0.6 公尺；改球的大小時這裡要一起改。
  const devtools = new EventTarget();
  devtools.addEventListener('observe', (event) => {
    const renderer = event.detail;
    if (!renderer?.render || renderer.__wrapped) return;
    renderer.__wrapped = true;
    const render = renderer.render;
    renderer.render = function (scene, camera) {
      render.call(this, scene, camera);
      if (!camera.isPerspectiveCamera) return;
      window.__cam = camera;
      window.__scene = scene;
      let air = 0;
      let hand = 0;
      scene.traverseVisible((mesh) => {
        const geometry = mesh.geometry;
        if (!mesh.isMesh || geometry?.type !== 'SphereGeometry' || geometry.parameters.thetaLength <= 3) return;
        const m = mesh.matrixWorld.elements;
        const radius = geometry.parameters.radius * Math.hypot(m[0], m[1], m[2]);
        if (Math.abs(radius - 0.075) > 0.0005 && Math.abs(radius - 0.45) > 0.001) return;
        if (mesh.parent?.isBone) hand += 1;
        else air += 1;
      });
      __frames.push([now(), air, hand, camera.fov]);
    };
  });
  window.__THREE_DEVTOOLS__ = devtools;
})()`;

// ---- 瀏覽器 ----

/**
 * 啟動一個獨立設定檔的無頭 Chrome，不會動到使用者正在用的瀏覽器。
 * @param {object} options
 * @param {number} options.port 偵錯連接埠
 * @param {string} options.out 截圖的資料夾
 * @param {number} options.W 視窗的寬，每個分頁相同；readOptions 由 --size 讀出
 * @param {number} options.H 視窗的高
 * @param {boolean} [options.background] true 時保留瀏覽器對背景分頁的節流，測試切到背景時才需要
 */
export async function launch({ port, out, W, H, background = false }) {
  if (!existsSync(CHROME)) throw new Error(`找不到 Chrome：${CHROME}，請設定環境變數 CHROME_PATH`);
  const http = `http://127.0.0.1:${port}`;
  if (await fetch(`${http}/json/version`).catch(() => null)) throw new Error(`連接埠 ${port} 已被占用，請用 --port 換一個`);

  const profile = mkdtempSync(joinPath(tmpdir(), 'baseball-chrome-'));
  const flags = ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run'];
  if (process.platform === 'darwin') flags.push('--use-angle=metal'); // 用顯示卡，否則畫面很慢
  if (!background) flags.push('--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding');
  const chrome = spawn(CHROME, [...flags, 'about:blank'], { stdio: 'ignore' });
  const kill = () => chrome.kill();
  process.on('exit', kill);

  for (let i = 0; ; i += 1) {
    if (await fetch(`${http}/json/version`).catch(() => null)) break;
    if (i > 100) throw new Error('Chrome 沒有啟動');
    await sleep(200);
  }

  return {
    http,
    open: (name, options) => openPage(http, out, name, { W, H, ...options }),
    async close() {
      kill();
      process.off('exit', kill);
      await sleep(700); // 等 Chrome 放開設定檔
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

/** 在獨立的 browser context 開分頁：cookie 不和其他分頁共用，測試兩個登入的人時需要 */
async function createIsolatedTarget(http) {
  const { webSocketDebuggerUrl } = await (await fetch(`${http}/json/version`)).json();
  const socket = new WebSocket(webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener('open', done));
  let id = 0;
  const call = (method, params) =>
    new Promise((done) => {
      const callId = (id += 1);
      socket.addEventListener('message', function listen(event) {
        const message = JSON.parse(event.data);
        if (message.id !== callId) return;
        socket.removeEventListener('message', listen);
        done(message.result);
      });
      socket.send(JSON.stringify({ id: callId, method, params }));
    });
  const { browserContextId } = await call('Target.createBrowserContext');
  const { targetId } = await call('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true });
  // 這條連線要留著：關掉它，獨立的 context 會跟著消失。Chrome 結束時自然斷線
  return { id: targetId, webSocketDebuggerUrl: `${http.replace('http', 'ws')}/devtools/page/${targetId}` };
}

const KEYSTROKES = {
  Enter: { key: 'Enter', vk: 13, text: '\r' },
  Escape: { key: 'Escape', vk: 27 },
  Tab: { key: 'Tab', vk: 9 },
  ArrowLeft: { key: 'ArrowLeft', vk: 37 },
  ArrowRight: { key: 'ArrowRight', vk: 39 },
  KeyA: { key: 'a', vk: 65, text: 'a' },
  KeyD: { key: 'd', vk: 68, text: 'd' },
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`Digit${n}`, { key: String(n), vk: 48 + n, text: String(n) }])),
};

/** 開一個分頁。before 在載入網頁之前執行，可用來攔截請求；isolated 為 true 時不共用 cookie。 */
async function openPage(http, out, name, { url, W, H, focus = true, before, isolated = false }) {
  const target = isolated
    ? await createIsolatedTarget(http)
    : await (await fetch(`${http}/json/new?about:blank`, { method: 'PUT' })).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener('open', done));

  let id = 0;
  const waiting = new Map();
  const listeners = [];
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (!message.id) return listeners.forEach((listener) => listener(message));
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  const cdp = (method, params = {}) =>
    new Promise((done) => {
      id += 1;
      waiting.set(id, done);
      socket.send(JSON.stringify({ id, method, params }));
    });

  let pressed = false;
  const page = {
    name,
    cdp,
    onEvent: (listener) => listeners.push(listener),
    go: (to) => cdp('Page.navigate', { url: to }),
    front: () => fetch(`${http}/json/activate/${target.id}`),
    async close() {
      await fetch(`${http}/json/close/${target.id}`);
      socket.close();
    },
    /** 在頁面內執行一段程式並取回結果 */
    async ev(expression) {
      const { result } = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result?.exceptionDetails) {
        throw new Error(`${name}：${expression.slice(0, 90)} → ${result.exceptionDetails.exception?.description}`);
      }
      return result?.result?.value;
    },
    async until(expression, ms = 20000) {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline) {
        if (await page.ev(expression).catch(() => false)) return;
        await sleep(40);
      }
      throw new Error(`${name} 等太久：${expression}\n畫面：${await page.text()}`);
    },
    text: () => page.ev(`document.body.innerText.replace(/\\n+/g, ' | ')`),
    has: (text, ms) => page.until(`document.body.innerText.includes(${JSON.stringify(text)})`, ms),
    exists: (testId) => page.ev(`!!document.querySelector('[data-testid="${testId}"]')`),
    // 滑鼠一律用瀏覽器層級的事件，與真人操作走相同的路徑
    // 按住時移動也要帶 buttons，否則遊戲會當成放開的事件遺失而取消蓄力
    mouse(type, x, y) {
      if (type !== 'mouseMoved') pressed = type === 'mousePressed';
      const button = type === 'mouseMoved' && !pressed ? 'none' : 'left';
      return cdp('Input.dispatchMouseEvent', { type, x, y, button, buttons: pressed ? 1 : 0, clickCount: 1 });
    },
    /** 按下或放開一個鍵；type 是 'keyDown' 或 'keyUp'，code 例如 'KeyA'、'ArrowRight' */
    key: (type, code) => cdp('Input.dispatchKeyEvent', { type, code, key: code.replace('Key', '').toLowerCase() }),
    /** 點一下鍵盤 */
    async tap(code) {
      await page.key('keyDown', code);
      await page.key('keyUp', code);
    },
    /** 像真的鍵盤一樣按一下（帶 key 與字元），輸入框打得出字、按鈕會被按下。code 見 KEYSTROKES */
    async stroke(code, { hold = false, release = false } = {}) {
      const { key, vk, text } = KEYSTROKES[code];
      const event = { key, code, windowsVirtualKeyCode: vk };
      if (!release) await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...event, ...(text && { text }) });
      if (!hold) await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    },
    async click(x, y) {
      await page.mouse('mouseMoved', x, y);
      await page.mouse('mousePressed', x, y);
      await page.mouse('mouseReleased', x, y);
    },
    /** 點擊文字包含 label 的按鈕或勾選框 */
    async press(label) {
      const point = await page.ev(`(() => {
        const el = [...document.querySelectorAll('button, label')].find((b) => b.textContent.includes(${JSON.stringify(label)}));
        const r = el?.getBoundingClientRect();
        return r && [r.x + r.width / 2, r.y + r.height / 2];
      })()`);
      if (!point) throw new Error(`${name} 沒有按鈕「${label}」\n畫面：${await page.text()}`);
      await page.click(...point);
    },
    /** 收到的某種訊息，t 為收到的時間 */
    received: (type) => page.ev(`__recv.filter((m) => m[1].type === '${type}').map((m) => ({ t: m[0], ...m[1] }))`),
    /** 送出的某種訊息，t 為送出的時間 */
    sent: (type) => page.ev(`__sent.filter((m) => m[1].type === '${type}').map((m) => ({ t: m[0], ...m[1] }))`),
    /** 收到的某種訊息的總數 */
    count: (type) => page.ev(`__recv.filter((m) => m[1].type === '${type}').length`),
    /** 等到某種訊息的總數超過 before（先前用 count 取得的數字） */
    async waitCount(type, before, ms) {
      await page.until(`__recv.filter((m) => m[1].type === '${type}').length > ${before}`, ms);
    },
    /** 直接送訊息給伺服器，模擬改過的用戶端 */
    send: (message) => page.ev(`__ws.send(${JSON.stringify(JSON.stringify(message))})`),
    async shot(file) {
      const { result } = await cdp('Page.captureScreenshot', { format: 'png' });
      if (result) writeFileSync(joinPath(out, `${file}.png`), Buffer.from(result.data, 'base64'));
    },
  };

  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: focus });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });
  await before?.(page);
  if (url) await page.go(url);
  return page;
}

/** 開一個空白分頁蓋住目前的分頁，讓它變成背景（launch 要用 background: true）。回傳還原的函式。 */
export async function cover(browser, page) {
  const blank = await (await fetch(`${browser.http}/json/new?about:blank`, { method: 'PUT' })).json();
  await fetch(`${browser.http}/json/activate/${blank.id}`);
  await sleep(500);
  return async () => {
    await fetch(`${browser.http}/json/close/${blank.id}`);
    await page.front();
  };
}

/**
 * 可以切斷或延遲資料的 TCP 代理。stall() 之後兩個方向都不再轉送，也不送出關閉訊號，與拔掉網路線的情況相同；
 * setDelay(ms) 之後的資料單程晚 ms 毫秒送達，順序不變。
 * @param {number} listen 代理的連接埠
 * @param {number} to 伺服器的連接埠
 */
export async function startProxy(listen, to) {
  const pairs = new Set();
  let stalled = false;
  let delay = 0;
  const server = net.createServer((near) => {
    const far = net.connect(to, 'localhost');
    const pair = { near, far, dead: false };
    pairs.add(pair);
    const forward = (from, dest) => {
      let dueAt = 0; // 延遲改小時，後面的資料也不可超前
      from.on('data', (data) => {
        dueAt = Math.max(dueAt, performance.now() + delay);
        setTimeout(() => !pair.dead && !stalled && !dest.destroyed && dest.write(data), dueAt - performance.now());
      });
    };
    forward(near, far);
    forward(far, near);
    for (const side of [near, far]) {
      side.on('error', () => {});
      side.on('close', () => {
        if (pair.dead || stalled) return;
        near.destroy();
        far.destroy();
        pairs.delete(pair);
      });
    }
  });
  await new Promise((done, fail) => server.once('error', fail).listen(listen, done));
  return {
    setDelay(ms) {
      delay = ms;
    },
    stall() {
      stalled = true;
      for (const pair of pairs) pair.dead = true;
    },
    stop() {
      server.close();
      for (const { near, far } of pairs) {
        near.destroy();
        far.destroy();
      }
    },
  };
}

// ---- 聊天 ----

export const CHAT_INPUT = `document.querySelector('[data-testid="chat-input"]')`;

/** 按 Enter 開啟聊天（已開啟就不按） */
export async function openChat(page) {
  if (!(await page.exists('chat-input'))) await page.stroke('Enter');
  await page.until(`document.activeElement === ${CHAT_INPUT}`);
}

/** 打字並按 Enter 送出 */
export async function say(page, text) {
  await openChat(page);
  await page.cdp('Input.insertText', { text });
  await page.stroke('Enter');
  await page.until(`!${CHAT_INPUT}`);
}

/** 畫面上看得到的聊天訊息（收起時是最近幾則，展開時是全部） */
export const chatLines = (page) => page.ev(`[...document.querySelectorAll('[data-testid="chat-message"]')].map((li) => li.textContent)`);

// ---- 遊戲操作 ----

/** 大廳與等待畫面的內容有沒有放進視窗：外層放不下時會捲動，所以量它的內容高度 */
export const fitsWindow = (page) =>
  page.ev(`(() => {
    const el = document.getElementById('root').firstElementChild;
    return el.scrollWidth <= innerWidth && el.scrollHeight <= innerHeight;
  })()`);

/** 在暱稱欄位輸入（取代原本的內容）。還沒確定，按按鈕離開欄位時才會送出 */
export async function typeName(page, name) {
  const point = await page.ev(`(() => {
    const r = document.querySelector('[data-testid="nickname"]').getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  await page.click(...point);
  await page.ev(`document.querySelector('[data-testid="nickname"]').select()`);
  await page.cdp('Input.insertText', { text: name });
}

/** 建立房間，回傳 { room, watchUrl }；spectate 為 true 時開放觀戰，isPublic 為 true 時公開在首頁 */
export async function createRoom(page, url, { spectate = false, isPublic = false, name } = {}) {
  await page.go(url);
  await page.has('球員模型已載入', 60000);
  await page.has('已連上伺服器');
  if (name) await typeName(page, name);
  await page.press('建立房間');
  await page.has('房間代碼：');
  const room = (await page.text()).match(/房間代碼：[\s|]*([A-Z0-9_-]{6})/)[1];
  if (isPublic) {
    await page.press('公開房間');
    await page.has('已顯示在首頁');
  }
  if (!spectate) return { room, watchUrl: null };
  await page.press('開放觀戰');
  await page.has('給觀眾的觀戰連結');
  return { room, watchUrl: await page.ev(`[...document.querySelectorAll('code')].at(-1).textContent`) };
}

/** 首頁公開房間列表中，第 row 列（從 0 起算）按鈕中央的畫面座標；要先捲動到看得到 */
export async function publicRoomPoint(page, row) {
  const point = await page.ev(`(() => {
    const r = document.querySelectorAll('[data-testid="public-rooms"] li')[${row}]?.querySelector('button').getBoundingClientRect();
    return r && [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  if (!point) throw new Error(`${page.name} 的公開房間沒有第 ${row} 列`);
  return point;
}

/** 以真實滑鼠按首頁第 row 列（從 0 起算）的「加入」或「觀戰」。page.press('加入') 會按到「加入房間」 */
export const joinPublic = async (page, row) => page.click(...(await publicRoomPoint(page, row)));

/** 開邀請連結加入。第一次進來會先看到暱稱的小畫面，填上 name（可不給）後按「加入比賽」 */
export async function joinRoom(page, url, room, { name } = {}) {
  await page.go(`${url}?room=${encodeURIComponent(room)}`);
  await page.until(
    `!!document.querySelector('[data-testid="invite"]') || __recv.some((m) => ['room:loading', 'game:ready', 'room:error'].includes(m[1].type))`,
    60000,
  );
  if (!(await page.exists('invite'))) return;
  await page.has('已連上伺服器');
  if (name) await typeName(page, name);
  await page.press('加入比賽');
}

/** 等到比賽畫面出現，而且兩位球員都載入 */
export const waitPlaying = (page) =>
  page.until(
    `!!document.querySelector('#game-canvas canvas') && (() => {
      let players = 0;
      window.__scene?.traverse((o) => { if (o.isSkinnedMesh) players += 1; });
      return players > 1;
    })()`,
    60000,
  );

/** 落點座標 → 目前鏡頭中的畫面座標 */
export const toScreen = (page, targetX, targetY) =>
  page.ev(`(() => {
    const apply = (m, v) => [0, 1, 2, 3].map((i) => m[i] * v[0] + m[i + 4] * v[1] + m[i + 8] * v[2] + m[i + 12] * v[3]);
    const point = [${targetX * STRIKE_ZONE.halfWidth}, ${STRIKE_ZONE.centerY + targetY * STRIKE_ZONE.halfHeight}, ${STRIKE_ZONE.z}, 1];
    const p = apply(__cam.projectionMatrix.elements, apply(__cam.matrixWorldInverse.elements, point));
    return [((p[0] / p[3] + 1) / 2) * innerWidth, ((1 - p[1] / p[3]) / 2) * innerHeight];
  })()`);

/** 投手以滑鼠投一球：選落點 → 選球種 → 停下力量條。力道取決於點擊的時機，不固定。 */
export async function pitch(page, { targetX = 0, targetY = 0, type = PITCH_TYPES[0] } = {}) {
  await page.has('移動滑鼠瞄準', 30000);
  await sleep(300); // 大字停留後有 0.25 秒的點擊保護
  await page.click(...(await toScreen(page, targetX, targetY)));
  await page.has('重選落點');
  await sleep(150);
  const button = await page.ev(`(() => {
    const r = [...document.querySelectorAll('[data-testid="pitch-panel"] button')][${PITCH_TYPES.indexOf(type)}].getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  await page.click(...button);
  await sleep(380); // 選完球種後 0.25 秒內不能投出
  const panel = await page.ev(`(() => {
    const r = document.querySelector('[data-testid="pitch-panel"]').getBoundingClientRect();
    return [r.x + r.width / 2, r.y + 14];
  })()`);
  await page.click(...panel);
}

/**
 * 等打者收到 since 之後的那一球，回傳球路與時刻：releaseAt 球離手、arriveAt 球抵達本壘，與 now() 同一個時鐘。
 * 要自己安排按住與放開的時序時使用。
 */
export async function waitIncoming(page, since) {
  await page.until(`__recv.some((m) => m[1].type === 'pitch:incoming' && m[0] > ${since})`);
  const incoming = (await page.received('pitch:incoming')).at(-1);
  const releaseAt = incoming.t + PITCH_WINDUP_SEC * 1000;
  return { ...incoming, releaseAt, arriveAt: releaseAt + getFlightTime(incoming) * 1000 };
}

/**
 * 打者以滑鼠揮棒。要在投球前後立刻呼叫，since 是投球前的時間。
 * @param {object} [options]
 * @param {number} [options.late] 比球抵達晚幾毫秒放開，負數為提早
 * @param {number} [options.held] 按住幾毫秒；150 以下是輕點，600 以上蓄滿
 * @param {number} [options.offsetX] 打擊框中心與球的差距，單位同落點
 * @param {number} [options.offsetY]
 */
export async function swing(page, since, { late = 0, held = 330, offsetX = 0, offsetY = 0 } = {}) {
  const incoming = await waitIncoming(page, since);
  const release = incoming.arriveAt + late; // 放開左鍵的時刻
  const point = await toScreen(page, incoming.targetX + offsetX, incoming.targetY + offsetY);
  await page.mouse('mouseMoved', ...point);
  await sleep(release - held - now());
  await page.mouse('mousePressed', ...point);
  await sleep(release - now());
  await page.mouse('mouseReleased', ...point);
}

const BANNER = `document.querySelector('[data-testid="result-banner"]')`;
export const waitResultShown = (page) => page.until(`!!${BANNER}`);

/**
 * 等這一球的結果停留結束，記分板才是新的。球飛出去時大字要等落地才出現，所以要先等它出現，再等它消失。
 * @param {object} result 這一球的 hit:result
 */
export async function waitResultDone(page, result) {
  if (result.play) await waitResultShown(page);
  await page.until(`!${BANNER}`);
}

/** 記分板的文字，比分一律寫成紅隊（host）與藍隊（guest），各端才能互相比對；不含暱稱與角色 */
export async function readBoard(page) {
  const text = await page.ev(`(() => {
    const board = document.querySelector('[data-testid="scoreboard"]');
    if (!board) return null;
    const head = [...board.children].filter((c) => !c.dataset.testid).map((c) => c.innerText).filter(Boolean);
    const score = (team) => board.querySelector('[data-testid="score-' + team + '"]').lastElementChild.textContent;
    return [...head, '紅隊', score('host'), '藍隊', score('guest')].join(' ');
  })()`);
  return text?.replace(/\s+/g, ' ').trim();
}

/** 每一端都要成立的事：同時最多一顆球、console 乾淨、沒有跳出提示 */
export async function checkPage(page) {
  const { total, multiple, flying } = await page.ev(`({
    total: __frames.length,
    multiple: __frames.filter((f) => f[1] + f[2] > 1).length,
    flying: __frames.filter((f) => f[1]).length,
  })`);
  check(flying > 0 && multiple === 0, `${page.name} 同時最多一顆球（${total} 格，有球在飛 ${flying} 格，超過一顆 ${multiple} 格）`);
  const errors = await page.ev('__errs');
  check(errors.length === 0, `${page.name} console ${errors.slice(0, 3).join(' / ') || '乾淨'}`);
  const alerts = await page.ev('__alerts');
  check(alerts.length === 0, `${page.name} 沒有跳出提示 ${alerts.join(' / ')}`);
}
