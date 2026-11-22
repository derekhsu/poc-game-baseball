// server/index.js
const { WebSocketServer } = require('ws');
const { handleMessage, handleDisconnect } = require('./messageHandler');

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
