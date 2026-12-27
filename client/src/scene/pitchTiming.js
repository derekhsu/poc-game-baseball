// client/src/scene/pitchTiming.js
// 投球動畫與球的發射時機。數值量自 public/models/pitcher.fbx（全長 5.2 秒）：
// 右手在 2.1 秒前後速度最快且位置最高最前，即出手點。

/** 投球動畫從第幾秒開始播（略過前段的準備動作，只保留抬腿到出手） */
export const PITCH_CLIP_START = 1.2;

/** 動畫中球離手的時間點（秒） */
export const PITCH_CLIP_RELEASE = 2.1;

/** 從投出（收到 pitch:incoming / pitch:confirmed）到球離手的延遲（秒）；球與打者的計時都要加上這段 */
export const PITCH_WINDUP_SEC = PITCH_CLIP_RELEASE - PITCH_CLIP_START;

/**
 * 揮棒動畫的起播點（秒）：棒頭在 batter_hit.fbx 第 1.40 秒、batter_strike.fbx 第 1.18 秒掃過本壘，
 * 之前都在準備。各從 SWING_CONTACT_SEC 前播起：打者放開的那一刻、投手收到結果時就揮棒。
 */
export const SWING_CLIP_START = { hit: 1.35, strike: 1.13 };

/** 開始揮棒到棒頭掃過本壘的時間（秒）。盡量短，打者看到的揮棒才貼近判定的時間；揮棒的前段由淡入補上 */
export const SWING_CONTACT_SEC = 0.05;

/** 收到結果到切換成球場鏡頭的時間（秒）：晚於擊中，才看得到球被打出去 */
export const FIELD_VIEW_SEC = 0.35;

/** 揮棒動畫的淡入（秒）：不可超過 SWING_CONTACT_SEC，否則會混到待機姿勢 */
export const SWING_FADE_SEC = 0.05;

/**
 * 收到結果後還要幾秒球才離棒；在這之前球停在擊球點。
 * 打者的畫面在放開時就揮了，棒頭通常早已掃過，球立刻飛出；投手的畫面收到結果才揮。
 * @param {number | null} swingStartedAt 這個畫面開始揮棒的時間（performance.now()），還沒揮為 null
 * @param {number} now 收到結果的時間
 */
export function getContactDelay(swingStartedAt, now) {
  if (swingStartedAt === null) return SWING_CONTACT_SEC;
  return Math.max(SWING_CONTACT_SEC - (now - swingStartedAt) / 1000, 0);
}

/** 球離手時的位置（世界座標，公尺）：量自出手瞬間的右手，投手站在 [0, 0.2, -18.4]。球路從這裡開始 */
export const RELEASE_POINT = [0.22, 1.47, -17.15];

/**
 * 這一球離手後經過的秒數，出手前為負。球、軌跡、手上的球、投球動畫與自動判定都以 startedAt 為唯一起點。
 * @param {number} startedAt 收到這一球的時間（performance.now()），由 socket.js 寫入 incomingPitch
 * @param {number} now 同一個時鐘的現在時間；畫面更新時用 getFrameTime，同一格的所有物件才會一致
 */
export function getSecondsSinceRelease(startedAt, now) {
  return (now - startedAt) / 1000 - PITCH_WINDUP_SEC;
}

/**
 * 這一格的時間（與 performance.now() 同一個時鐘）。R3F 每格開始時只讀一次，
 * 所以同一格的元件拿到相同的值；各自呼叫 performance.now() 可能剛好跨過出手時刻，畫面上出現兩顆球。
 * @param {object} state useFrame 的第一個參數
 */
export function getFrameTime(state) {
  return state.clock.oldTime;
}
