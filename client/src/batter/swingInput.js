// client/src/batter/swingInput.js
// 揮棒操作的規則（純函式，不碰 DOM 與 store）：按住蓄力，放開就揮棒；快速點一下則以按下為準。
// 時間都是與 performance.now() 同一個時鐘的毫秒數；滑鼠事件用 timeStamp。
import { getNoSwingDelay, getSwingTiming } from '../scene/pitchPath.js';
import { getSecondsSinceRelease } from '../scene/pitchTiming.js';
import { getPower } from '../scene/hitZone.js';

/**
 * 按住不到這個時間（毫秒）算輕點：時機取按下的時間，不蓄力。
 * 一般點一下約 0.06 到 0.12 秒，取 0.15 秒留一點餘裕；再長就分不清是輕點還是短蓄力。
 */
export const TAP_MAX_MS = 150;

/** 按住到現在的蓄力 0–1。一律從按下起算：手還按著，投球時蓄力就不歸零 */
export function getChargePower(pressedAt, now) {
  return getPower((now - pressedAt) / 1000);
}

/**
 * 手按著的時候要不要蓄力（顯示蓄力畫面）。大字停留中也維持；
 * 只有球飛出去時，以及已揮棒還在等結果時（框停在揮棒的位置）不蓄力。
 * @param {{ gamePhase: string, gameState: string, resultHold: boolean, activePlay: object | null, incomingPitch: object | null }} state store 的狀態
 * @param {object | null} swungPitch 最後一次揮棒回應的那一球
 */
export function canCharge({ gamePhase, gameState, resultHold, activePlay, incomingPitch }, swungPitch) {
  if (gamePhase !== 'playing' || activePlay) return false;
  return resultHold || gameState !== 'ball_in_flight' || incomingPitch !== swungPitch;
}

/**
 * 放開左鍵時該做什麼。
 * - swing：揮棒，附上時機與蓄力
 * - practice：投手還沒投球，揮一次試試看；不送任何訊息
 * - cancel：沒有球可以打或球還沒離手，放掉蓄力，不算回應這一球
 * - ignore：這次按下已經取消或用掉，或球已過本壘（由自動判定回應）
 * @param {object | null} pitch 還沒回應過、正在飛的球；沒有時為 null
 * @param {number | null} pressedAt 按下的時間；沒有有效的按下時為 null
 * @param {number} releasedAt 放開的時間
 * @param {boolean} [canPractice] 現在可以試揮嗎（等投手投球、沒有結果停留）
 * @returns {{ action: 'swing', timing: number, power: number } | { action: 'practice' | 'cancel' | 'ignore' }}
 */
export function resolveRelease(pitch, pressedAt, releasedAt, canPractice = false) {
  if (pressedAt === null) return { action: 'ignore' };
  if (!pitch && canPractice) return { action: 'practice' };
  if (!pitch || getSecondsSinceRelease(pitch.startedAt, releasedAt) < 0) return { action: 'cancel' };
  if (getNoSwingDelay(pitch, releasedAt) === 0) return { action: 'ignore' };
  // 輕點時玩家是用按下的那一刻去對球，手指放開的時間不能算成晚揮
  const isTap = releasedAt - pressedAt < TAP_MAX_MS;
  const timing = getSwingTiming(pitch, isTap ? pressedAt : releasedAt);
  const power = isTap ? 0 : getChargePower(pressedAt, releasedAt);
  // NaN 經 JSON 會變成 null，伺服器會判揮空；算不出來就不揮，由自動判定回應
  if (!Number.isFinite(timing) || !Number.isFinite(power)) return { action: 'ignore' };
  return { action: 'swing', timing, power };
}
