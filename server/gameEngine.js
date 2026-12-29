// server/gameEngine.js
const { getContactHeight, getLaunch, resolveBattedBall } = require('./battedBall');

const PITCH_TYPES = [
  'fastball', 'sinker', 'cutter', 'slider', 'forkball', 'changeup', 'curveball', 'knuckleball',
];
const TARGET_LIMIT = 1.6; // 落點離好球帶中心的上限，與 client/src/scene/pitcherView.js 相同

/**
 * 建立比賽開始時的計數。每次呼叫都回傳新的物件。
 * 比分以席位為鍵（host = 建立房間的一方，guest = 加入的一方），不以角色為鍵：
 * 角色每半局交換，席位不會。
 * @returns {{ strikes: number, balls: number, outs: number, score: { host: number, guest: number } }}
 */
function initialCount() {
  return { strikes: 0, balls: 0, outs: 0, score: { host: 0, guest: 0 } };
}

// 各結果得到的分數；沒有壘包，安打與保送直接得分
const RUNS = { hit: 1, home_run: 2, walk: 1 };

// 揮棒判定的門檻。client/src/scene/hitZone.js 有左右與高低的副本用來畫打擊框，要一起改（測試會比對）
const FOUL_TIMING = 0.5; // 125 毫秒；超過 75 毫秒會打到界外線外，見 battedBall.js 的 fairTiming

const BATTED_LABELS = {
  hit: 'HIT!',
  home_run: 'HOME RUN!',
  fly_out: 'FLY OUT',
  ground_out: 'GROUND OUT',
  foul: 'FOUL',
};

// 蓄力越滿，打得到球心的範圍（畫面上的打擊框）越小；擦棒界外是框外再加約一個球的半徑
function getSwingZone(power) {
  const scale = 1 - 0.4 * power ** 2;
  const hitX = 0.5 * scale;
  const hitY = 0.35 * scale;
  return { hitX, hitY, foulX: hitX + 0.25, foulY: hitY + 0.21 };
}

// 打擊框中心可以離開好球帶，但離好球帶邊緣不超過 3 個球的距離（公尺），量直線距離，所以角落是圓角。
// client/src/scene/hitZone.js 有同一份，要一起改（測試會比對）；好球帶半寬、半高與 strikeZone.js 相同
const SWING_REACH = 0.225;
const ZONE_HALF_WIDTH = 0.3;
const ZONE_HALF_HEIGHT = 0.35;

// 打者的站位：-4 到 4 的整數，0 是正中間，正數靠近本壘（右打時即畫面右側、targetX 正向）。
// 框中心的左右範圍寬 62.5 公分，中心跟著站位移動，兩端 ±21.25 公分；同樣與 hitZone.js 一致
const STANCE_MAX = 4;
const STANCE_STEP = 0.2125 / STANCE_MAX;
const SWING_HALF_WIDTH = 0.3125;

const isValidStance = (stance) => Number.isInteger(stance) && Math.abs(stance) <= STANCE_MAX;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const clampUnit = (value) => clamp(value, -1, 1);

/**
 * 把揮棒的框中心限制在範圍內，超出時取範圍上最近的點。不修改傳入的物件。
 * 範圍是兩個條件的交集：離好球帶邊緣不超過 SWING_REACH，而且左右在這個站位搆得到的寬度內。
 * @param {object | null} swing 揮棒資料
 * @param {number} [stance] 伺服器記錄的站位
 * @returns {object | null} 範圍內、沒揮棒或落點不是有限數字時傳回原物件（後者由 resolveAtBat 判揮空）
 */
function limitSwing(swing, stance = 0) {
  if (!swing) return swing;
  const { directionX, directionY } = swing;
  // 好球帶外的部分（公尺）
  const overX = (directionX - clampUnit(directionX)) * ZONE_HALF_WIDTH;
  const overY = (directionY - clampUnit(directionY)) * ZONE_HALF_HEIGHT;
  const distance = Math.hypot(overX, overY);
  // 字串之類的值會被上面的運算轉成數字，要另外排除
  if (!Number.isFinite(directionX) || !Number.isFinite(directionY)) return swing;
  // 先限制離好球帶的距離；容許浮點誤差，限制過的值再限制一次才不會變
  const scale = distance > SWING_REACH + 1e-9 ? SWING_REACH / distance : 1;
  let x = scale === 1 ? directionX : clampUnit(directionX) + (overX * scale) / ZONE_HALF_WIDTH;
  let y = scale === 1 ? directionY : clampUnit(directionY) + (overY * scale) / ZONE_HALF_HEIGHT;

  const center = stance * STANCE_STEP;
  const minX = (center - SWING_HALF_WIDTH) / ZONE_HALF_WIDTH;
  const maxX = (center + SWING_HALF_WIDTH) / ZONE_HALF_WIDTH;
  if (x < minX - 1e-9 || x > maxX + 1e-9) {
    // 超出站位的寬度：停在那一側的邊上，高低再限制在這條邊上離好球帶不超過 SWING_REACH 的範圍
    x = clamp(x, minX, maxX);
    const maxY = 1 + Math.sqrt(SWING_REACH ** 2 - ((x - clampUnit(x)) * ZONE_HALF_WIDTH) ** 2) / ZONE_HALF_HEIGHT;
    y = clamp(directionY, -maxY, maxY);
  }
  return x === directionX && y === directionY ? swing : { ...swing, directionX: x, directionY: y };
}

function isValidSwing({ timing, directionX, directionY, power }) {
  return [timing, directionX, directionY, power].every(Number.isFinite) && power >= 0 && power <= 1;
}

/**
 * 投球內容是否合法。球種以清單比對，不用物件查表，否則 toString 之類的名稱也會通過。
 * @param {{ pitchType: string, targetX: number, targetY: number, speed: number }} pitch pitch:throw 的內容
 * @returns {boolean}
 */
function isValidPitch({ pitchType, targetX, targetY, speed }) {
  return PITCH_TYPES.includes(pitchType)
    && [targetX, targetY].every((value) => Number.isFinite(value) && Math.abs(value) <= TARGET_LIMIT)
    && Number.isFinite(speed) && speed >= 0 && speed <= 1;
}

/**
 * 判定一球的結果。
 * @param {{ type: string, targetX: number, targetY: number }} pitch targetX/Y 是好球帶正規化座標，-1~1 內為好球
 * @param {{ timing: number, directionX: number, directionY: number, power: number } | null} swing 沒揮棒為 null；欄位不合法時判揮空
 * @param {number} [stance] 打者的站位
 * @returns {{ outcome: string, label: string, play?: object }}
 *   outcome 為 'strike'|'ball'|'foul'|'hit'|'home_run'|'fly_out'|'ground_out'；
 *   play 是球飛出去的路徑（見 battedBall.js），球沒有飛出去時沒有這個欄位
 */
function resolveAtBat(pitch, swing, stance = 0) {
  const inStrikeZone = Math.abs(pitch.targetX) <= 1 && Math.abs(pitch.targetY) <= 1;

  if (!swing) {
    return inStrikeZone
      ? { outcome: 'strike', label: 'STRIKE!' }
      : { outcome: 'ball', label: 'BALL' };
  }

  const miss = { outcome: 'strike', label: 'STRIKE!' };
  if (!isValidSwing(swing)) return miss;

  // timing: 0(太早) ~ 1(完美) ~ 2(太晚)；directionX/Y 是打擊框中心，與落點同一個座標
  const { directionX, directionY } = limitSwing(swing, stance);
  const timingError = swing.timing - 1;
  const errorX = directionX - pitch.targetX;
  const errorY = directionY - pitch.targetY;
  const { hitX, hitY, foulX, foulY } = getSwingZone(swing.power);

  if (!(Math.abs(timingError) < FOUL_TIMING && Math.abs(errorX) < foulX && Math.abs(errorY) < foulY)) return miss;
  // 球心在框外：只擦到棒，球不會飛出去
  if (!(Math.abs(errorX) < hitX && Math.abs(errorY) < hitY)) return { outcome: 'foul', label: BATTED_LABELS.foul };

  // 高低要反過來：框瞄得比球低，擊中球的下緣，球往上飛
  const launch = getLaunch({ timingError, missX: errorX / hitX, missY: -errorY / hitY, power: swing.power });
  const { outcome, play } = resolveBattedBall(launch, getContactHeight(pitch.targetY));
  return { outcome, label: BATTED_LABELS[outcome], play };
}

/**
 * 依這一球的結果更新計數，回傳新的計數與事件。不修改傳入的 count。
 * @param {{ strikes: number, balls: number, outs: number, score: { host: number, guest: number } }} count 目前的計數
 * @param {string} outcome resolveAtBat 的 outcome；其他值不改變計數
 * @param {'host' | 'guest'} battingSeat 目前打擊方的席位，安打、全壘打與保送的得分加在這個席位
 * @returns {{ count: object, event: 'walk' | 'out' | 'inning_over' | 'hit' | 'home_run' | null }} 新的計數與事件
 * @throws {RangeError} battingSeat 不是 'host' 或 'guest'（不論 outcome 為何）
 */
function applyResult(count, outcome, battingSeat) {
  // 一開始就驗證，不等到安打才發現：傳錯席位（例如傳成角色名稱）會讓分數記到不存在的鍵上
  if (battingSeat !== 'host' && battingSeat !== 'guest') {
    throw new RangeError(`battingSeat 必須是 'host' 或 'guest'，收到的是 ${String(battingSeat)}`);
  }

  const next = {
    ...count,
    score: { ...count.score },
  };

  // 這個打席結束：好壞球歸零
  const endAtBat = (event) => {
    next.balls = 0;
    next.strikes = 0;
    return { count: next, event };
  };
  const scoreRuns = (event) => {
    next.score[battingSeat] += RUNS[event];
    return endAtBat(event);
  };
  // 三振、接殺與滾地出局共用
  const recordOut = () => {
    next.outs += 1;
    return endAtBat(next.outs >= 3 ? 'inning_over' : 'out');
  };

  if (outcome === 'ball') {
    next.balls += 1;
    if (next.balls >= 4) return scoreRuns('walk'); // 沒有代價的話投手可以一直投壞球
  } else if (outcome === 'strike') {
    next.strikes += 1;
    if (next.strikes >= 3) return recordOut();
  } else if (outcome === 'fly_out' || outcome === 'ground_out') {
    return recordOut();
  } else if (outcome === 'hit' || outcome === 'home_run') {
    return scoreRuns(outcome);
  } else if (outcome === 'foul') {
    if (next.strikes < 2) next.strikes += 1;
    // foul with 2 strikes: no change
  }

  return { count: next, event: null };
}

/**
 * 依比分判定勝負。不修改傳入的 score。
 * @param {{ host: number, guest: number }} score 以席位為鍵的比分
 * @returns {'host' | 'guest' | 'draw'} 分數較高的席位；同分為 'draw'
 */
function determineWinner(score) {
  if (score.host > score.guest) return 'host';
  if (score.guest > score.host) return 'guest';
  return 'draw';
}

module.exports = {
  initialCount, isValidPitch, isValidSwing, limitSwing, resolveAtBat, applyResult, determineWinner, PITCH_TYPES, SWING_REACH, STANCE_MAX, isValidStance,
};
