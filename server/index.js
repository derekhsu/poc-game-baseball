// server/index.js
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const wss = new WebSocketServer({ port: PORT });

console.log(`WebSocket server running on ws://localhost:${PORT}`);

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw);
      handleMessage(ws, msg);
    } catch (e) {
      console.error('Invalid message:', e);
    }
  });
  ws.on('close', () => handleDisconnect(ws));
});

function send(ws, type, payload = {}) {
  ws.send(JSON.stringify({ type, ...payload }));
}

function handleMessage(ws, msg) {
  // 在後續 Task 中實作
}

function handleDisconnect(ws) {
  // 在後續 Task 中實作
}

module.exports = { send };
