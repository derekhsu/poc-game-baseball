// server/index.js
// 本機的 Node.js 伺服器：把 ws 套件接到 gameServer.js。線上版是 cloudflare/src/index.js，規則與房間共用。
const { WebSocketServer } = require('ws');
const { readConfig } = require('./config');
const { createGameServer } = require('./gameServer');
const { createLimitedLog } = require('./limitedLog');
const { createSwingLogFile } = require('./swingLogFile');

const SHUTDOWN_TIMEOUT_MS = 3000;

const config = readConfig(process.env);
const log = createLimitedLog();
const swingLog = createSwingLogFile({ file: config.swingLogFile, maxBytes: config.swingLogMaxBytes, log });
const game = createGameServer({ config, onSwing: swingLog.write, abort: (ws) => ws.terminate(), log });
const wss = new WebSocketServer({ port: config.port, maxPayload: config.maxMessageBytes });

wss.on('listening', async () => {
  // 測試以這一行判斷伺服器已經就緒，見 test/helpers/e2e.js
  console.log(`WebSocket server running on ws://localhost:${config.port}`);
  console.log(`揮棒紀錄：${await swingLog.check()}`);
});

wss.on('connection', (ws) => {
  // 沒有監聽 error 的話，一則不合法的訊框就會讓整個程序結束；ws 會自己關閉出錯的連線
  ws.on('error', (err) => game.fail(ws, err));
  ws.on('message', (raw) => game.receive(ws, raw));
  ws.on('close', () => game.leave(ws));
  game.accept(ws);
});

let isClosing = false;
async function shutdown() {
  if (isClosing) return;
  isClosing = true;
  setTimeout(() => process.exit(0), SHUTDOWN_TIMEOUT_MS).unref(); // 有連線不理會關閉訊號時不再等
  const closed = new Promise((resolve) => { wss.close(resolve); });
  game.close();
  await closed;
  await swingLog.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
