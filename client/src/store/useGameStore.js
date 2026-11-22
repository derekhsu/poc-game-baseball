// client/src/store/useGameStore.js
import { create } from 'zustand';

export const useGameStore = create((set) => ({
  roomId: null,
  role: null,           // 'pitcher' | 'batter'，目前的角色，每半局交換
  seat: null,           // 'host' | 'guest' | null，席位：建立房間為 host、加入為 guest，整場不變
  gamePhase: 'lobby',   // 'lobby' | 'waiting' | 'playing' | 'game_over'
  gameState: 'pitcher_turn', // 'pitcher_turn' | 'ball_in_flight'
  count: { strikes: 0, balls: 0, outs: 0 },
  score: { host: 0, guest: 0 }, // 以席位為鍵；「你 / 對手」的對應見 scoreSelectors.js
  winner: null,         // 'host' | 'guest' | 'draw' | null，由伺服器在 game:over 判定
  inningHalf: 'top',
  lastResult: null,     // { outcome, label }
  incomingPitch: null,  // { pitchType, targetX, targetY, speed }

  setRoom: (roomId, role) => set({ roomId, role }),
  setSeat: (seat) => set({ seat }),
  setGamePhase: (phase) => set({ gamePhase: phase }),
  setGameState: (state) => set({ gameState: state }),
  setCount: (count) => set({ count }),
  setScore: (score) => set({ score }),
  setWinner: (winner) => set({ winner }),
  setLastResult: (result) => set({ lastResult: result }),
  setIncomingPitch: (pitch) => set({ incomingPitch: pitch }),
  setInningHalf: (half) => set({ inningHalf: half }),
  resetCount: () => set({ count: { strikes: 0, balls: 0, outs: 0 } }),
}));
