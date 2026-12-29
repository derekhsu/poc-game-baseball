// 打者的站位與揮棒姿勢的換算（純函式，不碰 DOM，可直接以 node 執行）。
// 揮棒時讓棒身掃過打擊框。只跟著框，不看球，不判斷有沒有打中。
import { clampSwingTarget, getStanceShift } from './hitZone.js';
import { SWING_CONTACT_SEC } from './pitchTiming.js';
import { getArrivalPoint } from './strikeZone.js';

/** 打者的站位。動畫是右打（左腳朝投手、胸口朝 +x），所以站在本壘的 -x 側 */
export const BATTER_STANCE = { position: [-1.18, 0, 0.5], rotation: Math.PI };

/** 換站位時移過去的時間（秒） */
export const STANCE_MOVE_SEC = 0.12;

/**
 * 換站位途中打者的左右位移（公尺）。只由時間推算。
 * @param {{ from: number, to: number, startedAt: number }} move 位移與開始的毫秒時間
 */
export function getStanceX({ from, to, startedAt }, now) {
  const t = Math.min(Math.max((now - startedAt) / (STANCE_MOVE_SEC * 1000), 0), 1);
  return t === 1 ? to : from + (to - from) * t * t * (3 - 2 * t);
}

export const CLIP_FPS = 30;
export const HIT_FRAMES = 60; // 打擊動畫只取到收棒站穩（第 2 秒），後段會跑離原位，回待機時像滑回來

/**
 * 擊球那一格（SWING_CLIP_START + SWING_CONTACT_SEC）、打者在 BATTER_STANCE 時量到的世界座標（公尺）。
 * pivot 是前傾的軸心（Spine 骨頭），head 是棒頭（球棒上離握點 67 公分處）。換模型、動畫或站位要重新量。
 */
export const SWING_CONTACT_POSE = {
  hit: { pivot: [-1.14, 1.051], head: [-0.209, 0.781] },
  strike: { pivot: [-1.12, 1.032], head: [-0.182, 0.888] },
};

// 姿勢的分配（公尺）。低球下蹲、高球舉手，剩下的高低才靠前傾或後仰；
// 左右先移髖部（雙腳不動），腿長不夠的部分才整個人移動
const DROP_RATE = 0.6; // 比擊球高度低多少，下蹲其中的幾成
const MAX_DROP = 0.28;
const HAND_RATE = 0.5;
const MAX_HANDS = 0.3;
const HIP_REACH = 0.3; // 站直時髖部往本壘最多移多少腳仍踩得到；下蹲後多 MAX_REACH_DROP
const MAX_REACH_DROP = 0.1; // 只為了讓髖部移得更遠，最多下蹲這麼多
const HIP_BACK = -0.3;
// 框中心不必落在棒頭：往外到棒尖、往內到棒身粗段都算碰到
const BARREL_OUT = 0.08;
const BARREL_IN = 0.15;

const POSE_HOLD_SEC = 0.15; // 維持到棒子掃過本壘
/** 開始揮棒到姿勢完全復原的時間（秒） */
export const POSE_END_SEC = 0.65;
/** 試揮播完後淡回待機的時間（秒）：整段要短於投球準備時間，才不會疊到正式揮棒 */
export const PRACTICE_RETURN_SEC = 0.2;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const REST = { lean: 0, hip: 0, drop: 0, hands: 0, body: 0 };
const smooth = (t) => t * t * (3 - 2 * t);

/**
 * 擊球那一刻要加上的姿勢，由 swingRig.js 套到骨架上。
 * @param {'hit' | 'strike'} clip 揮棒動畫
 * @param {{ targetX: number, targetY: number } | null} aim 打擊框中心
 * @param {number} [stance] 打者的站位；姿勢從站位算起，回傳值不含站位本身的位移
 * @returns {{ lean: number, hip: number, drop: number, hands: number, body: number }} lean 是上半身繞世界 z 軸的角度
 *   （弧度，正為後仰）；其餘單位公尺：hip 髖部往 +x、drop 髖部下沉、hands 舉手、body 整個人往 +x。
 *   沒有框或算不出有限數字時都是 0
 */
export function getSwingPose(clip, aim, stance = 0) {
  const contact = SWING_CONTACT_POSE[clip];
  if (!contact || !Number.isFinite(aim?.targetX) || !Number.isFinite(aim?.targetY)) return REST;
  const { targetX, targetY } = clampSwingTarget(aim, stance);
  const [arrivalX, y] = getArrivalPoint(targetX, targetY);
  const x = arrivalX - getStanceShift(stance); // 換到量測姿勢時的站位來算
  const { pivot, head } = contact;
  const below = head[1] - y; // 比原本的擊球高度低多少
  const hands = clamp(-below * HAND_RATE, 0, MAX_HANDS);
  const drop = Math.max(
    clamp(below * DROP_RATE, 0, MAX_DROP),
    clamp(x - head[0] - HIP_REACH, 0, MAX_REACH_DROP),
  );
  const radius = Math.hypot(head[0] - pivot[0], head[1] - pivot[1]);
  const restAngle = Math.atan2(head[1] - pivot[1], head[0] - pivot[0]);
  const lean = Math.asin(clamp((y - pivot[1] + drop - hands) / radius, -1, 1)) - restAngle;
  const off = x - (pivot[0] + radius * Math.cos(restAngle + lean));
  const need = off > 0 ? Math.max(off - BARREL_OUT, 0) : Math.min(off + BARREL_IN, 0);
  const hip = clamp(need, HIP_BACK, HIP_REACH + Math.min(drop, MAX_REACH_DROP));
  return { lean, hip, drop, hands, body: Math.max(need - hip, 0) };
}

/** 開始揮棒後第幾秒姿勢的強度 0–1：擊球那一刻到位，掃過本壘後慢慢復原 */
export function getPoseWeight(elapsedSec) {
  if (!(elapsedSec > 0 && elapsedSec < POSE_END_SEC)) return 0;
  if (elapsedSec < SWING_CONTACT_SEC) return smooth(elapsedSec / SWING_CONTACT_SEC);
  if (elapsedSec <= POSE_HOLD_SEC) return 1;
  return smooth((POSE_END_SEC - elapsedSec) / (POSE_END_SEC - POSE_HOLD_SEC));
}

/**
 * 打者現在要顯示哪一次揮棒；都沒有為 null。key 換了 Character 才會重播。
 * 試揮優先：正式揮棒要到下一球才清掉，而它開始時會清掉試揮，所以兩者並存時試揮一定比較新。
 * 試揮播完也不清，清掉正式揮棒時 key 才不會退回去、自己再揮一次。
 * @param {{ name: string, startedAt: number, aim: object | null } | null} official 正式揮棒
 * @param {{ seq: number, startedAt: number, aim: object } | null} practice 試揮
 */
export function getShownSwing(official, practice) {
  if (practice) {
    const { seq, startedAt, aim } = practice;
    return { name: 'hit', key: `practice-${seq}`, startedAt, aim, returnSec: PRACTICE_RETURN_SEC };
  }
  return official && { ...official, key: `swing-${official.startedAt}` };
}
