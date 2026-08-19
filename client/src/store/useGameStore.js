// client/src/store/useGameStore.js
import { create } from 'zustand';

export const useGameStore = create((set) => ({
  roomId: null,
  role: null,           // 'pitcher' | 'batter'
  gamePhase: 'lobby',   // 'lobby' | 'waiting' | 'playing' | 'game_over'
  gameState: 'pitcher_turn', // 'pitcher_turn' | 'ball_in_flight'
  count: { strikes: 0, balls: 0, outs: 0 },
  score: { pitcher: 0, batter: 0 },
  inningHalf: 'top',
  lastResult: null,     // { outcome, label }
  incomingPitch: null,  // { pitchType, targetX, targetY, speed }

  setRoom: (roomId, role) => set({ roomId, role }),
  setGamePhase: (phase) => set({ gamePhase: phase }),
  setGameState: (state) => set({ gameState: state }),
  setCount: (count) => set({ count }),
  setScore: (score) => set({ score }),
  setLastResult: (result) => set({ lastResult: result }),
  setIncomingPitch: (pitch) => set({ incomingPitch: pitch }),
  setInningHalf: (half) => set({ inningHalf: half }),
  resetCount: () => set({ count: { strikes: 0, balls: 0, outs: 0 } }),
}));
