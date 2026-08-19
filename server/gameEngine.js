// server/gameEngine.js

const PITCH_TYPES = ['fastball', 'curveball', 'slider'];

function initialCount() {
  return { strikes: 0, balls: 0, outs: 0, score: { pitcher: 0, batter: 0 } };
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

// 更新計數，回傳新計數與事件
function applyResult(count, outcome) {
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
    next.score.batter += 1;
    next.balls = 0;
    next.strikes = 0;
    return { count: next, event: 'hit' };
  } else if (outcome === 'foul') {
    if (next.strikes < 2) next.strikes += 1;
    // foul with 2 strikes: no change
  }

  return { count: next, event: null };
}

module.exports = { initialCount, resolveAtBat, applyResult, PITCH_TYPES };
