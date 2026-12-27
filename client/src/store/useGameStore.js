// client/src/store/useGameStore.js
import { create } from 'zustand';

export const useGameStore = create((set) => ({
  connectionStatus: 'connecting', // 'connecting' | 'open' | 'offline'，與伺服器的連線；offline 時會自動重試
  connectionLost: false, // 比賽或等待對手時連線中斷，大廳要顯示提示；開始下一個動作後清除
  roomId: null,
  role: null,           // 'pitcher' | 'batter'，目前的角色，每半局交換
  seat: null,           // 'host' | 'guest' | null，席位：建立房間為 host、加入為 guest，整場不變
  gamePhase: 'lobby',   // 'lobby' | 'waiting' | 'playing' | 'game_over'
  gameState: 'pitcher_turn', // 'pitcher_turn' | 'ball_in_flight'
  count: { strikes: 0, balls: 0, outs: 0 },
  score: { host: 0, guest: 0 }, // 以席位為鍵；「你 / 對手」的對應見 scoreSelectors.js
  winner: null,         // 'host' | 'guest' | 'draw' | null，由伺服器在 game:over 判定
  inningHalf: 'top',
  lastResult: null,     // { outcome, label, swung, play }，畫面上的大字；球飛出去才有 play
  activePlay: null,     // 球飛出去時的結果，加上 startedAt（收到結果的 performance.now()）與 contactSec（之後幾秒球離棒）；球落地才設定 lastResult
  resultHold: false,    // 結果停留中：球還在飛或大字還在，投手不能選落點；與 activePlay、lastResult 同時清除
  batterSwing: null,    // 'hit' | 'strike' | null，打者正在播的揮棒動畫；到下一球才清除，不隨 lastResult 消失
  swingStartedAt: null, // 開始播 batterSwing 的 performance.now()，兩者一起改；收到結果時用來算球何時離棒
  incomingPitch: null,  // { pitchType, targetX, targetY, speed, startedAt }，startedAt 為收到這一球的 performance.now()

  setConnectionStatus: (status) => set({ connectionStatus: status }),
  setConnectionLost: (lost) => set({ connectionLost: lost }),
  setRoom: (roomId, role) => set({ roomId, role }),
  setSeat: (seat) => set({ seat }),
  setGamePhase: (phase) => set({ gamePhase: phase }),
  setGameState: (state) => set({ gameState: state }),
  setCount: (count) => set({ count }),
  setScore: (score) => set({ score }),
  setWinner: (winner) => set({ winner }),
  // 大字與停留一起改，不會有「大字消失了但還不能操作」或相反的一格
  showResult: (result) => set({ lastResult: result, resultHold: true }),
  // 球飛出去：先飛，結果確定時再由 revealResult 顯示大字
  startPlay: (result) => set({ activePlay: result, lastResult: null, resultHold: true }),
  revealResult: () => set((state) => ({ lastResult: state.activePlay })),
  clearResult: () => set({ activePlay: null, lastResult: null, resultHold: false }),
  setBatterSwing: (swing) => set({ batterSwing: swing, swingStartedAt: swing && performance.now() }),
  setIncomingPitch: (pitch) => set({ incomingPitch: pitch }),
  setInningHalf: (half) => set({ inningHalf: half }),
  resetCount: () => set({ count: { strikes: 0, balls: 0, outs: 0 } }),
  // 新的一場開始前清掉上一場的比賽狀態；房間、席位、角色與 gamePhase 由呼叫端設定
  resetMatch: () => set({
    connectionLost: false,
    gameState: 'pitcher_turn',
    count: { strikes: 0, balls: 0, outs: 0 },
    score: { host: 0, guest: 0 },
    winner: null,
    inningHalf: 'top',
    lastResult: null,
    activePlay: null,
    resultHold: false,
    batterSwing: null,
    swingStartedAt: null,
    incomingPitch: null,
  }),
}));
