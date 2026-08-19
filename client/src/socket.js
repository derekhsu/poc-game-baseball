// client/src/socket.js
import { useGameStore } from './store/useGameStore';

const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:8080';

let ws = null;

export function connect() {
  if (ws && ws.readyState === WebSocket.OPEN) return ws;

  ws = new WebSocket(WS_URL);

  ws.onopen = () => console.log('[WS] Connected');
  ws.onclose = () => console.log('[WS] Disconnected');
  ws.onerror = (e) => console.error('[WS] Error', e);
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    handleServerMessage(msg);
  };

  return ws;
}

export function send(type, payload = {}) {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, ...payload }));
  }
}

function handleServerMessage(msg) {
  const store = useGameStore.getState();

  switch (msg.type) {
    case 'room:created':
      store.setRoom(msg.roomId, msg.role);
      store.setGamePhase('waiting');
      break;
    case 'room:error':
      alert(`Room error: ${msg.error}`);
      break;
    case 'game:ready':
      store.setRoom(store.roomId, msg.role);
      store.setGamePhase('playing');
      break;
    case 'pitch:incoming':
      store.setIncomingPitch(msg);
      store.setGameState('ball_in_flight');
      break;
    case 'pitch:confirmed':
      store.setGameState('ball_in_flight');
      break;
    case 'hit:result':
      store.setLastResult({ outcome: msg.outcome, label: msg.label });
      setTimeout(() => store.setLastResult(null), 2000);
      break;
    case 'count:update':
      store.setCount({ strikes: msg.strikes, balls: msg.balls, outs: msg.outs });
      store.setScore(msg.score);
      store.setGameState('pitcher_turn');
      store.setIncomingPitch(null);
      break;
    case 'inning:switch':
      store.setInningHalf(msg.half);
      store.resetCount();
      store.setRoom(store.roomId, store.role === 'pitcher' ? 'batter' : 'pitcher');
      store.setGameState('pitcher_turn');
      break;
    case 'game:over':
      store.setScore(msg.score);
      store.setGamePhase('game_over');
      break;
    case 'opponent:disconnected':
      alert('對手已斷線');
      store.setGamePhase('lobby');
      break;
  }
}
