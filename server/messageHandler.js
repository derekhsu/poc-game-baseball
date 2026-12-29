// server/messageHandler.js
const { createMatchState, removeGuest, createRoom, countRooms, getJoinError, joinRoom, findRoomByListId, getRoomByWs, removePlayer, getNames, getVerified, getAccounts, broadcast, sendToSpectators, sendTo } = require('./room');
const { announceStart, setSpectating, spectate, stopWatching, endSpectating } = require('./spectators');
const { setIdentity } = require('./nickname');
const { setPublic, relist } = require('./publicRooms');
const { isValidPitch, isValidStance, isValidSwing, limitSwing, resolveAtBat, applyResult, determineWinner } = require('./gameEngine');

// 由 gameServer.js 在啟動時設定；單元測試不設定就沒有上限，也不記錄
let maxRooms = Infinity;
let spectatorLimits = { maxSpectators: Infinity, maxSpectatorsPerRoom: Infinity };
let onPitchResolved = () => {};
let onRename = () => {};
let onResult = () => {};
let getProfile = () => null;

/**
 * @param {object} options
 * @param {number} [options.maxRooms] 同時存在的房間上限
 * @param {number} [options.maxSpectators] 全站的觀戰人數上限
 * @param {number} [options.maxSpectatorsPerRoom] 每場的觀戰人數上限
 * @param {(room: object, swing: object | null, result: object) => void} [options.onPitchResolved]
 *   每一球判定後、更新計數前呼叫一次
 * @param {(accountId: string, name: string | null) => void} [options.onRename] 登入者的暱稱有變動時呼叫
 * @param {(result: { accounts: object, score: object, winner: string }) => void} [options.onResult]
 *   兩個不同的登入者打完一場時呼叫一次；accounts、score 以席位為鍵
 * @param {(accountId: string) => object | null} [options.getProfile] 個人頁面的內容
 */
function configure(options) {
  ({
    maxRooms = Infinity, onPitchResolved = () => {}, onRename = () => {}, onResult = () => {}, getProfile = () => null,
  } = options);
  const { maxSpectators = Infinity, maxSpectatorsPerRoom = Infinity } = options;
  spectatorLimits = { maxSpectators, maxSpectatorsPerRoom };
}

function handleMessage(ws, msg) {
  switch (msg.type) {
    case 'heartbeat': // 用戶端對心跳的回覆；有收到就夠了，由 connections.js 計算
      break;
    case 'ping': // 用戶端一段時間沒收到心跳時，用來確認連線還在不在
      sendTo(ws, 'pong', {});
      break;
    case 'player:loaded': {
      // 跟著連線而不是房間：換房或再開一場時不必重送
      if (ws._isLoaded) return;
      ws._isLoaded = true;
      const room = getRoomByWs(ws);
      if (room?.state === 'loading') startWhenLoaded(room);
      break;
    }
    case 'player:set_name':
      // 只能在首頁改：名字在整場比賽中不變，列表上的房主名字也不會變
      if (!getRoomByWs(ws) && !ws._watching) rename(ws, msg.name);
      break;
    case 'account:profile': {
      // 只回給本人；訪客與不能登入的連線忽略
      const profile = ws._accountId && getProfile(ws._accountId);
      if (profile) sendTo(ws, 'account:profile', profile);
      break;
    }
    case 'room:create': {
      // 離開時會刪除的房間不佔名額；第一球前的 guest 離開，房間會留下
      const current = getRoomByWs(ws);
      if (countRooms() - (current && !keepsRoom(current, ws) ? 1 : 0) >= maxRooms) {
        sendTo(ws, 'room:error', { error: 'room_limit' });
        return;
      }
      leaveRoom(ws);
      const room = createRoom(ws);
      // seat 一律取自連線的 _seat（由 room.js 指定），不在這裡寫死
      sendTo(ws, 'room:created', { roomId: room.id, role: 'pitcher', seat: ws._seat });
      break;
    }
    case 'room:join': {
      // 確定能加入才離開舊房間；加入失敗時原本的房間不變
      const error = getJoinError(msg.roomId, ws);
      if (error) {
        sendTo(ws, 'room:error', { error });
        return;
      }
      enterRoom(ws, msg.roomId);
      break;
    }
    case 'room:join_public': {
      const room = findRoomByListId(msg.listId);
      // 被別人搶先、取消公開與房間關閉不分開說明，才不會透露私人房間是否存在
      if (!room || getJoinError(room.id, ws)) {
        sendTo(ws, 'room:error', { error: 'public_room_gone' });
        ws._listKey = undefined; // 他看到的列表已經過時，立刻再送一次，不等下一次推送
        return;
      }
      enterRoom(ws, room.id);
      break;
    }
    case 'room:set_public':
      setPublic(ws, msg.enabled);
      break;
    case 'room:set_spectating':
      setSpectating(ws, msg.enabled);
      break;
    case 'room:spectate':
      spectate(ws, msg.watchId, spectatorLimits);
      break;
    case 'room:rematch':
      requestRematch(ws);
      break;
    case 'batter:move': {
      // 只有投手投出前可以移動；不合法或沒變就忽略，不必通知
      const room = getRoomByWs(ws);
      if (!room || room.batter !== ws || room.state !== 'pitcher_turn') return;
      if (!isValidStance(msg.stance) || msg.stance === room.stance) return;
      room.stance = msg.stance;
      sendTo(room.pitcher, 'batter:moved', { stance: room.stance });
      sendToSpectators(room, 'batter:moved', { stance: room.stance });
      break;
    }
    case 'pitch:throw': {
      const room = getRoomByWs(ws);
      if (!room || room.pitcher !== ws || room.state !== 'pitcher_turn') return;
      // 不合法就忽略：房間仍在 pitcher_turn，投手可以重投，不會卡住
      if (!isValidPitch(msg)) return;
      room.currentPitch = { type: msg.pitchType, targetX: msg.targetX, targetY: msg.targetY, speed: msg.speed };
      room.state = 'ball_in_flight';
      room.hasPitched = true;
      // 站位隨球路送出：投出瞬間才送到的移動不算，打者以這個值為準
      const incoming = { pitchType: msg.pitchType, targetX: msg.targetX, targetY: msg.targetY, speed: msg.speed, stance: room.stance };
      sendTo(room.batter, 'pitch:incoming', incoming);
      sendTo(room.pitcher, 'pitch:confirmed', { stance: room.stance });
      sendToSpectators(room, 'pitch:incoming', incoming); // 與打者同時，不會更早知道球路
      break;
    }
    case 'swing:attempt': {
      const room = getRoomByWs(ws);
      if (!room || room.batter !== ws || room.state !== 'ball_in_flight') return;
      // 內容不檢查也不忽略：不合法的值由 resolveAtBat 判揮空，忽略會讓雙方停在 ball_in_flight
      resolvePitch(room, {
        timing: msg.timing,
        directionX: msg.directionX,
        directionY: msg.directionY,
        power: msg.power,
      });
      break;
    }
    case 'pitch:no_swing': {
      const room = getRoomByWs(ws);
      if (!room || room.batter !== ws || room.state !== 'ball_in_flight') return;
      resolvePitch(room, null);
      break;
    }
  }
}

// 登入者的名字有變動才通知寫入帳號，寫入失敗不影響這條連線
function rename(ws, name) {
  const previous = ws._name ?? null;
  setIdentity(ws, name);
  if (ws._accountId && ws._name !== previous) onRename(ws._accountId, ws._name);
}

/** 離開原本的房間並加入另一個。呼叫前須先以 getJoinError 確認能加入 */
function enterRoom(ws, roomId) {
  leaveRoom(ws);
  const { room } = joinRoom(roomId, ws);
  room.matchId = crypto.randomUUID();
  startWhenLoaded(room);
}

/**
 * 雙方的模型都載入完才開始，否則網路慢的一方看不到第一球；還沒的話告訴雙方目前的狀態。
 * @param {object} room 雙方都已加入、狀態為 loading 的房間
 * @returns {void}
 */
function startWhenLoaded(room) {
  const { pitcher, batter } = room;
  const isReady = Boolean(pitcher._isLoaded && batter._isLoaded);
  if (isReady) room.state = 'pitcher_turn';
  const names = getNames(room);
  const verified = getVerified(room);
  for (const [ws, role] of [[pitcher, 'pitcher'], [batter, 'batter']]) {
    const player = { role, seat: ws._seat, names, ...(verified && { verified }) };
    if (isReady) sendTo(ws, 'game:ready', player);
    else {
      const opponent = ws === pitcher ? batter : pitcher;
      sendTo(ws, 'room:loading', { ...player, opponentLoaded: Boolean(opponent._isLoaded) });
    }
  }
  announceStart(room); // 在 game:ready 之後：用戶端收到 game:ready 會清掉上一場的狀態
}

/**
 * 判定目前這一球的結果、更新計數並廣播給雙方；第三個出局時接著處理換局或比賽結束。
 * 呼叫前須先確認房間狀態為 ball_in_flight。
 * @param {object} room 房間（見 room.js 的 createRoom）
 * @param {{ timing: number, directionX: number, directionY: number, power: number } | null} attempt 打者送來的揮棒資料；未揮棒時為 null
 * @returns {void}
 */
function resolvePitch(room, attempt) {
  const swing = limitSwing(attempt, room.stance); // 站位只看伺服器記的；判定、紀錄與送出的揮棒位置都用限制過的值
  const pitch = room.currentPitch;
  const result = resolveAtBat(pitch, swing, room.stance);
  const { outcome, label, play } = result;
  onPitchResolved(room, swing, result);
  const { count, event } = applyResult(room.count, outcome, room.battingSeat);
  room.count = count;
  room.state = 'pitcher_turn';

  // swung：沒揮棒的好球與揮空的 outcome 相同，兩端靠它決定要不要播揮棒動畫
  broadcast(room, 'hit:result', {
    outcome,
    label: event === 'walk' ? 'WALK' : label, // 第四個壞球會得分，大字要和一般壞球分得出來
    swung: swing !== null,
    // 投手與觀戰者照這個位置畫揮棒；內容不合法時沒有這個欄位
    ...(swing && isValidSwing(swing) && { swing: { directionX: swing.directionX, directionY: swing.directionY } }),
    ...(play && { play }), // 球飛出去時才有：兩端用同一組參數畫出擊球路徑
  });
  broadcast(room, 'count:update', {
    strikes: count.strikes,
    balls: count.balls,
    outs: count.outs,
    score: count.score,
  });

  if (event === 'inning_over') handleInningOver(room);
}

function handleInningOver(room) {
  if (room.half === 'top') {
    // 換攻守
    room.half = 'bottom';
    room.count.outs = 0;
    room.count.strikes = 0;
    room.count.balls = 0;
    room.stance = 0;
    const tmp = room.pitcher;
    room.pitcher = room.batter;
    room.batter = tmp;
    // 打擊方的席位跟著角色一起反轉；比分以席位為鍵，score 本身不動
    room.battingSeat = room.battingSeat === 'host' ? 'guest' : 'host';
    room.pitcher._role = 'pitcher';
    room.batter._role = 'batter';
    room.state = 'pitcher_turn';
    broadcast(room, 'inning:switch', { half: 'bottom', score: room.count.score });
  } else {
    // 遊戲結束
    room.state = 'game_over';
    const score = room.count.score;
    const winner = determineWinner(score);
    broadcast(room, 'game:over', { winner, score });
    // 雙方都登入而且不是同一個帳號才記
    const accounts = getAccounts(room);
    if (accounts.host && accounts.guest && accounts.host !== accounts.guest) onResult({ accounts, score: { ...score }, winner });
  }
}

/** 打完後某一方想再打一場；兩人都按了才重新開始 */
function requestRematch(ws) {
  const room = getRoomByWs(ws);
  if (!room || room.state !== 'game_over') return;
  const isNew = !room.rematch.has(ws._seat);
  room.rematch.add(ws._seat);
  if (room.rematch.size === 2) {
    restartMatch(room);
    return;
  }
  // 一定回覆送出的人，用戶端才分得出伺服器認不認得這個訊息
  sendTo(ws, 'room:rematch', { you: true, opponent: false });
  if (isNew) sendTo(ws === room.pitcher ? room.batter : room.pitcher, 'room:rematch', { you: false, opponent: true });
}

// 同一個房間從頭開始：房主先投，換一個 matchId，揮棒紀錄才不會混在一起
function restartMatch(room) {
  const { pitcher, batter } = room; // 下半局交換過，打完時投手是 guest
  const [host, guest] = pitcher._seat === 'host' ? [pitcher, batter] : [batter, pitcher];
  Object.assign(room, createMatchState(), { pitcher: host, batter: guest, state: 'loading', matchId: crypto.randomUUID() });
  host._role = 'pitcher';
  guest._role = 'batter';
  startWhenLoaded(room);
}

// 這一場還沒投球時，加入的一方離開不影響房間
const keepsRoom = (room, ws) => ws._seat === 'guest' && !room.hasPitched;

// 房主回到等待畫面；代碼、公開與觀戰的設定都保留
function returnToWaiting(room) {
  removeGuest(room);
  relist(room);
  // 順序不可顛倒：用戶端收到 room:waiting 時會清掉上一場的狀態，包含公開與觀戰
  sendTo(room.pitcher, 'room:waiting', { role: 'pitcher', seat: 'host' });
  sendTo(room.pitcher, 'room:public', { enabled: room.isPublic });
  announceStart(room);
}

/**
 * 離開目前的房間並通知另一方與觀戰者；觀戰者則只是停止觀戰。不在任何房間時不做事。斷線與換房共用。
 * @param {object} ws 離開的連線
 * @returns {void}
 */
function leaveRoom(ws) {
  stopWatching(ws);
  const current = getRoomByWs(ws);
  if (current && keepsRoom(current, ws)) {
    returnToWaiting(current);
    return;
  }
  const room = removePlayer(ws);
  if (!room) return;
  const finished = room.state === 'game_over';
  const other = room.pitcher || room.batter;
  // finished：打完後離開，另一方留在結果畫面。舊網頁不看這個欄位，照舊回首頁
  if (other) sendTo(other, 'opponent:disconnected', finished ? { finished } : {});
  endSpectating(room, finished ? 'finished' : 'player_left');
}

function handleDisconnect(ws) {
  leaveRoom(ws);
}

module.exports = { configure, handleMessage, handleInningOver, handleDisconnect };
