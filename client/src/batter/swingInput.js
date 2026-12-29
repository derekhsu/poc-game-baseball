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

/** 按住到現在的蓄力 0–1；球還沒來就先按住時，從這一球的 startedAt 起算 */
export function getChargePower(pitch, pressedAt, now) {
  return getPower((now - Math.max(pressedAt, pitch.startedAt)) / 1000);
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
  const power = isTap ? 0 : getChargePower(pitch, pressedAt, releasedAt);
  // NaN 經 JSON 會變成 null，伺服器會判揮空；算不出來就不揮，由自動判定回應
  if (!Number.isFinite(timing) || !Number.isFinite(power)) return { action: 'ignore' };
  return { action: 'swing', timing, power };
}
