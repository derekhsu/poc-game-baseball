// client/src/store/useGameStore.js
import { create } from 'zustand';

let practiceSeq = 0; // 試揮的序號，整個頁面不重複，連續試揮才認得出是新的一次

export const useGameStore = create((set) => ({
  connectionStatus: 'connecting', // 'connecting' | 'open' | 'offline'，與伺服器的連線；offline 時會自動重試
  offlineReason: '', // 伺服器主動關閉連線的原因（例如 'server_full'），一般斷線為空字串；文字見 errorText.js
  offlineStopped: false, // offline 而且不再自動重試
  closing: null,        // 房間即將被伺服器關閉：{ reason, sec, receivedAt }
  connectionLost: false, // 比賽或等待對手時連線中斷，大廳要顯示提示；開始下一個動作後清除
  lobbyError: null, // 大廳要顯示的錯誤代碼（room:error 的 error 等），開始下一個動作後清除
  isRequestingRoom: false, // 已送出建立或加入房間、還沒有回應；期間不可再送，否則第二次會讓人離開剛進去的房間
  modelLoad: { status: 'idle', progress: null, error: null }, // 自己的模型載入狀態，見 modelLoader.js；與單場比賽無關
  opponentLoaded: false, // 等待開始時（gamePhase 為 loading），對手是否已載入完
  queue: null,          // 排隊中：{ ahead, offerSec?, receivedAt }，輪到時才有 offerSec；receivedAt 為收到時的 performance.now()
  roomId: null,
  role: null,           // 'pitcher' | 'batter'，目前的角色，每半局交換
  seat: null,           // 'host' | 'guest' | null，席位：建立房間為 host、加入為 guest，整場不變
  gamePhase: 'lobby',   // 'lobby' | 'waiting' | 'loading' | 'playing' | 'game_over'；觀戰者在比賽畫面之外是 'watching'
  isSpectator: false,   // 用觀戰連結開啟的頁面；role、seat 與 roomId 一律是 null
  watchStatus: 'entering', // 觀戰頁面的狀態或結束的原因，見 watchText.js
  spectating: null,     // 玩家才有：{ enabled, watching, watchId }，這場是否開放觀戰與人數；watchId 只有房主有
  isPublic: false,      // 等待對手時，自己的房間是否公開在首頁；以伺服器的回應為準
  opponentLeft: false,  // 對手離開但自己留在原畫面：房主回到等待，或打完後停在結果畫面
  rematch: { you: false, opponent: false }, // 打完後誰按了「再來一局」，以伺服器的回應為準
  rematchPending: false, // 已送出、還沒回應
  rematchUnavailable: null, // 'disconnected' | 'no_response' | null，不能再來一局的原因
  publicRooms: null,    // 首頁的公開房間 { waiting, playing, receivedAt }，receivedAt 為收到時的 performance.now()；null 表示還沒收到。與單場比賽無關
  nickname: '',         // 暱稱輸入欄位的內容，確定輸入前可能還沒整理過；與單場比賽無關
  inviteRoomId: null,   // 從邀請連結進來、正在問暱稱的房間代碼；加入有回應或離開大廳流程時清掉
  names: { host: null, guest: null }, // 這一場兩個席位的暱稱，沒有取名為 null
  verified: { host: false, guest: false }, // 兩個席位是不是登入者，與 names 一起設定
  account: undefined,   // 登入的帳號 { name }；null 是訪客；undefined 代表這裡沒有登入。與單場比賽無關
  isProfileOpen: false, // 首頁上打開了個人頁面；離開首頁時關閉
  profile: null,        // 個人頁面的資料 { status, data }，見 profile.js；與單場比賽無關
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
  swingAim: null,       // { targetX, targetY }，batterSwing 的打擊框中心；打者取自自己的滑鼠，其他人取自 hit:result，沒有就用原本的姿勢
  practiceSwing: null,  // { seq, startedAt, aim }，打者的試揮，只有自己看得到；正式揮棒、換局與新的一場時清掉（播完不清，見 getShownSwing）
  stance: 0,            // 打者的站位 -4 到 4；投球後以伺服器送來的值為準，換局歸零
  incomingPitch: null,  // { pitchType, targetX, targetY, speed, startedAt }，startedAt 為收到這一球的 performance.now()

  setConnectionStatus: (status, reason = '', isStopped = false) => set((state) => ({
    connectionStatus: status,
    offlineReason: reason,
    offlineStopped: isStopped,
    // 沒連上時收不到列表的更新，也等不到回應；重新連上會再收到一份列表
    ...(status !== 'open' && { publicRooms: null, isRequestingRoom: false }),
    // 斷線後不保留順位
    ...(status !== 'open' && state.queue && { queue: null, lobbyError: 'queue_lost' }),
  })),
  setQueue: (queue) => set({ queue }),
  setClosing: (closing) => set({ closing }),
  setLobbyError: (error) => set({ lobbyError: error }),
  startRoomRequest: () => set({ isRequestingRoom: true, lobbyError: null, connectionLost: false }),
  // 有回應了：失敗時傳入錯誤代碼；進入房間時不傳，連同舊的說明一起清掉
  endRoomRequest: (error = null) => set({ isRequestingRoom: false, inviteRoomId: null, lobbyError: error }),
  setNickname: (nickname) => set({ nickname }),
  setInviteRoomId: (inviteRoomId) => set({ inviteRoomId }),
  setNames: (names, verified = { host: false, guest: false }) => set({ names, verified }),
  setAccount: (account) => set({ account }),
  setProfileOpen: (isProfileOpen) => set({ isProfileOpen }),
  setProfile: (profile) => set({ profile }),
  setModelLoad: (modelLoad) => set({ modelLoad }),
  setOpponentLoaded: (loaded) => set({ opponentLoaded: loaded }),
  setConnectionLost: (lost) => set({ connectionLost: lost }),
  setRoom: (roomId, role) => set({ roomId, role }),
  setSeat: (seat) => set({ seat }),
  setGamePhase: (phase) => set({ gamePhase: phase, ...(phase !== 'lobby' && { isProfileOpen: false }) }),
  startWatching: () => set({ isSpectator: true, roomId: null, role: null, seat: null }),
  setWatchStatus: (status) => set({ watchStatus: status }),
  setSpectating: (spectating) => set({ spectating }),
  setIsPublic: (isPublic) => set({ isPublic }),
  setPublicRooms: (publicRooms) => set({ publicRooms }),
  setOpponentLeft: (opponentLeft) => set({ opponentLeft }),
  // 只通知對手按了（you 為 false）時，自己送出的請求仍在等回覆
  setRematch: (rematch) => set(rematch.you ? { rematch, rematchPending: false, rematchUnavailable: null } : { rematch }),
  setRematchPending: (rematchPending) => set({ rematchPending }),
  setRematchUnavailable: (reason) => set({ rematchUnavailable: reason, rematchPending: false }),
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
  // 正式揮棒開始時丟掉試揮，之後清掉 batterSwing 才不會把舊的試揮重播一次
  setBatterSwing: (swing, aim = null) => set({
    batterSwing: swing,
    swingStartedAt: swing && performance.now(),
    swingAim: aim,
    ...(swing && { practiceSwing: null }),
  }),
  startPracticeSwing: (aim) => set({ practiceSwing: { seq: ++practiceSeq, startedAt: performance.now(), aim } }),
  clearPracticeSwing: () => set({ practiceSwing: null }),
  setStance: (stance) => set({ stance }),
  setIncomingPitch: (pitch) => set({ incomingPitch: pitch }),
  setInningHalf: (half) => set({ inningHalf: half }),
  resetCount: () => set({ count: { strikes: 0, balls: 0, outs: 0 } }),
  // 新的一場開始前清掉上一場的比賽狀態；房間、席位、角色與 gamePhase 由呼叫端設定
  resetMatch: () => set({
    queue: null,
    closing: null,
    connectionLost: false,
    lobbyError: null,
    isRequestingRoom: false,
    inviteRoomId: null,
    names: { host: null, guest: null },
    verified: { host: false, guest: false },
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
    swingAim: null,
    practiceSwing: null,
    stance: 0,
    incomingPitch: null,
    isPublic: false,
    opponentLeft: false,
    rematch: { you: false, opponent: false },
    rematchPending: false,
    rematchUnavailable: null,
    spectating: null, // 開放觀戰時，伺服器會在 game:ready 之後再送一次
  }),
}));
