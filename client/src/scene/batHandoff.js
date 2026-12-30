// client/src/scene/batHandoff.js
// 純函式：打出去的球從投來的球當時的位置接續，不跳回本壘。位置只由球路與時間決定。
import { getBattedPosition } from './battedBall.js';
import { getFlyingPosition } from './pitchPath.js';
import { FIELD_VIEW_SEC, getSecondsSinceRelease } from './pitchTiming.js';

/**
 * 打出去的球此刻的位置（貼地修正前）。
 * 擊球路徑一律從本壘中央出發，投來的球當時可能偏左右、高低，或停在本壘後方：
 * 起點取收到結果那一刻投來的球的位置，差距在離棒後逐漸收掉，切換球場鏡頭時正好歸零。
 * @param {object} activePlay store 的 activePlay：play、startedAt、contactSec
 * @param {object | null} pitch 被打中的那一球
 * @param {number} elapsed 收到結果後的秒數
 * @returns {[number, number, number]}
 */
export function getHandoffPosition({ play, startedAt, contactSec }, pitch, elapsed) {
  const position = getBattedPosition(play, elapsed - contactSec);
  const start = pitch && getFlyingPosition(pitch, getSecondsSinceRelease(pitch.startedAt, startedAt));
  if (!start) return position;
  const progress = (elapsed - contactSec) / (FIELD_VIEW_SEC - contactSec);
  const remain = 1 - Math.min(Math.max(progress, 0), 1);
  const contact = getBattedPosition(play, 0);
  return position.map((value, i) => value + (start[i] - contact[i]) * remain);
}
