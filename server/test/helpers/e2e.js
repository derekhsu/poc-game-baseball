// server/test/helpers/e2e.js
// 端對端測試的輔助程式：以子行程啟動真正的伺服器，並用 ws 用戶端與它對話。
// 所有等待都以「收到訊息」或「行程事件」為準，另加逾時當作保險，不使用固定時間的 sleep。

const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

const SERVER_DIR = path.join(__dirname, '..', '..');
const READY_TEXT = 'WebSocket server running';

const STARTUP_TIMEOUT_MS = 5000;
const MESSAGE_TIMEOUT_MS = 3000;
const SHUTDOWN_TIMEOUT_MS = 2000;

// 仍在執行的子行程。測試行程本身意外結束時，用來確保不留下殘存的伺服器。
const liveChildren = new Set();

process.on('exit', () => {
  for (const child of liveChildren) child.kill('SIGKILL');
});

/**
 * 向作業系統要一個目前空閒的連接埠。
 * @returns {Promise<number>}
 */
function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

/**
 * 以子行程啟動 `node index.js`，等標準輸出出現啟動訊息才回傳。
 * @param {number} port
 * @param {object} [env] 另外指定的環境變數（例如上限與心跳間隔）
 * @returns {Promise<{ child: import('node:child_process').ChildProcess, port: number, url: string }>}
 */
function startServer(port, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['index.js'], {
      cwd: SERVER_DIR,
      env: { ...process.env, PORT: String(port), ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    liveChildren.add(child);
    child.once('exit', () => liveChildren.delete(child));

    let stdout = '';
    let stderr = '';
    let settled = false;

    const fail = (reason) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      reject(new Error(`${reason}\nstdout: ${stdout}\nstderr: ${stderr}`));
    };

    const timer = setTimeout(
      () => fail(`伺服器在 ${STARTUP_TIMEOUT_MS}ms 內沒有印出啟動訊息`),
      STARTUP_TIMEOUT_MS,
    );

    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (settled || !stdout.includes(READY_TEXT)) return;
      settled = true;
      clearTimeout(timer);
      resolve({ child, port, url: `ws://127.0.0.1:${port}` });
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('error', (err) => fail(`無法啟動伺服器：${err.message}`));
    child.once('exit', (code, signal) => fail(`伺服器在就緒前結束（code=${code}, signal=${signal}）`));
  });
}

/**
 * 結束伺服器子行程並等它真的結束。SIGTERM 無效時改用 SIGKILL。
 * @param {import('node:child_process').ChildProcess | undefined} child
 * @returns {Promise<void>}
 */
function stopServer(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    const timer = setTimeout(() => child.kill('SIGKILL'), SHUTDOWN_TIMEOUT_MS);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

/**
 * 建立 ws 用戶端，連線完成後回傳。收到的訊息依序放進佇列，由 `next()` 逐則取出。
 * @param {string} url
 * @param {string} name 逾時或錯誤訊息中用來辨識用戶端的名稱
 * @returns {Promise<{
 *   name: string,
 *   send: (type: string, payload?: object) => void,
 *   next: () => Promise<object>,
 *   pending: () => object[],
 *   raw: WebSocket,
 *   closed: Promise<{ code: number, reason: string }>,
 *   close: () => Promise<void>,
 * }>}
 */
function connectClient(url, name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = []; // 已收到、尚未被取走的訊息
    const waiters = []; // 正在等下一則訊息的 { resolve, reject, timer }
    let failure = null; // 連線錯誤或關閉後，之後的 next() 一律以此失敗

    const failAll = (err) => {
      failure = failure || err;
      while (waiters.length > 0) {
        const waiter = waiters.shift();
        clearTimeout(waiter.timer);
        waiter.reject(failure);
      }
    };

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === 'heartbeat') {
        ws.send(raw.toString()); // 和真正的用戶端一樣回覆；心跳隨時會到，不參與訊息順序的比對
        return;
      }
      if (msg.type === 'room:list') return; // 在首頁時隨時會到，不參與順序的比對；由 roomList.test.js 測試
      const waiter = waiters.shift();
      if (!waiter) {
        queue.push(msg);
        return;
      }
      clearTimeout(waiter.timer);
      waiter.resolve(msg);
    });
    ws.on('close', () => failAll(new Error(`${name} 的連線已關閉`)));

    const closed = new Promise((res) => {
      ws.once('close', (code, reason) => res({ code, reason: reason.toString() }));
    });

    const client = {
      name,
      raw: ws, // 需要送出不合法內容或凍結連線的測試才直接使用
      closed,
      send(type, payload = {}) {
        ws.send(JSON.stringify({ type, ...payload }));
      },
      // 依收到的順序取出下一則訊息；還沒收到就等，逾時則失敗
      next() {
        if (queue.length > 0) return Promise.resolve(queue.shift());
        if (failure) return Promise.reject(failure);
        return new Promise((res, rej) => {
          const waiter = { resolve: res, reject: rej, timer: null };
          waiter.timer = setTimeout(() => {
            waiters.splice(waiters.indexOf(waiter), 1);
            rej(new Error(`${name} 在 ${MESSAGE_TIMEOUT_MS}ms 內沒有收到下一則訊息`));
          }, MESSAGE_TIMEOUT_MS);
          waiters.push(waiter);
        });
      },
      // 已收到但尚未取走的訊息（複本），用來確認沒有多餘的訊息
      pending() {
        return [...queue];
      },
      close() {
        return new Promise((res) => {
          if (ws.readyState === WebSocket.CLOSED) {
            res();
            return;
          }
          const timer = setTimeout(() => ws.terminate(), SHUTDOWN_TIMEOUT_MS);
          ws.once('close', () => {
            clearTimeout(timer);
            res();
          });
          // 還在連線中就直接中斷；其餘狀態走正常的關閉交握
          if (ws.readyState === WebSocket.CONNECTING) ws.terminate();
          else ws.close();
        });
      },
    };

    ws.once('open', () => resolve(client));
    ws.on('error', (err) => {
      failAll(err);
      reject(err);
    });
  });
}

module.exports = { getFreePort, startServer, stopServer, connectClient };
