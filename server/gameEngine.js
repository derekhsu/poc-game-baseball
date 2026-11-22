// server/gameEngine.js

const PITCH_TYPES = ['fastball', 'curveball', 'slider'];

/**
 * 建立比賽開始時的計數。每次呼叫都回傳新的物件。
 * 比分以席位為鍵（host = 建立房間的一方，guest = 加入的一方），不以角色為鍵：
 * 角色每半局交換，席位不會。
 * @returns {{ strikes: number, balls: number, outs: number, score: { host: number, guest: number } }}
 */
function initialCount() {
  return { strikes: 0, balls: 0, outs: 0, score: { host: 0, guest: 0 } };
}

// pitch: { type, targetX, targetY }  (targetX/Y: -1~1，好球帶正規化座標)
// swing: null | { timing, directionX }
// 回傳 { outcome: 'strike'|'ball'|'hit'|'foul', label }
function resolveAtBat(pitch, swing) {
  const inStrikeZone = Math.abs(pitch.targetX) <= 1 && Math.abs(pitch.targetY) <= 1;

  if (!swing) {
    return inStrikeZone
      ? { outcome: 'strike', label: 'STRIKE!' }
      : { outcome: 'ball', label: 'BALL' };
  }

  // timing: 0(太早) ~ 1(完美) ~ 2(太晚)
  const timingError = Math.abs(swing.timing - 1.0);
  // directionX: 打擊框相對球落點的偏移
  const directionError = Math.abs(swing.directionX - pitch.targetX);

  const isHit = timingError < 0.3 && directionError < 0.4;
  const isFoul = !isHit && timingError < 0.5;

  if (isHit) return { outcome: 'hit', label: 'HIT!' };
  if (isFoul) return { outcome: 'foul', label: 'FOUL' };
  return { outcome: 'strike', label: 'STRIKE!' };
}

/**
 * 依這一球的結果更新計數，回傳新的計數與事件。不修改傳入的 count。
 * @param {{ strikes: number, balls: number, outs: number, score: { host: number, guest: number } }} count 目前的計數
 * @param {string} outcome 'strike' | 'ball' | 'hit' | 'foul'；其他值不改變計數
 * @param {'host' | 'guest'} battingSeat 目前打擊方的席位，安打時加在這個席位的分數上
 * @returns {{ count: object, event: 'walk' | 'out' | 'inning_over' | 'hit' | null }} 新的計數與事件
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

  if (outcome === 'ball') {
    next.balls += 1;
    if (next.balls >= 4) {
      next.balls = 0;
      next.strikes = 0;
      return { count: next, event: 'walk' };
    }
  } else if (outcome === 'strike') {
    next.strikes += 1;
    if (next.strikes >= 3) {
      next.strikes = 0;
      next.balls = 0;
      next.outs += 1;
      if (next.outs >= 3) return { count: next, event: 'inning_over' };
      return { count: next, event: 'out' };
    }
  } else if (outcome === 'hit') {
    next.score[battingSeat] += 1;
    next.balls = 0;
    next.strikes = 0;
    return { count: next, event: 'hit' };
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

module.exports = { initialCount, resolveAtBat, applyResult, determineWinner, PITCH_TYPES };
