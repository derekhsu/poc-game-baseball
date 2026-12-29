// server/swingRecord.js
// 純函式：把一球整理成一筆匿名的揮棒紀錄。寫到哪裡由各執行環境決定，Node.js 的在 swingLogFile.js。
// 不可加入 IP、User-Agent、房間代碼或其他能識別玩家的資料。

const MS_PER_TIMING = 250; // timing 每差 1 是 0.25 秒，與 client/src/batter 的換算相同

// 揮棒的內容由用戶端送來，可能是任何值：不是有限數字就記 null，不可原樣寫入
const toNumber = (value, digits) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : null);

/**
 * 把一球整理成一筆紀錄。
 * @param {object} room 判定前的房間（matchId、half、battingSeat、currentPitch）
 * @param {object | null} swing 沒揮棒為 null
 * @param {{ outcome: string, play?: object }} result resolveAtBat 的結果
 * @param {Date} [time]
 */
function toSwingRecord(room, swing, { outcome, play }, time = new Date()) {
  const { type, speed, targetX, targetY } = room.currentPitch;
  return {
    time: time.toISOString(),
    match: room.matchId, // 隨機編號，與房間代碼無關
    batter: room.battingSeat, // 'host' | 'guest'，同一場的兩個人要分得出來
    pitch: type,
    speed: toNumber(speed, 3),
    targetX: toNumber(targetX, 3),
    targetY: toNumber(targetY, 3),
    swung: swing !== null,
    timingMs: toNumber((swing?.timing - 1) * MS_PER_TIMING, 1), // 負數為太早
    errorX: toNumber(swing?.directionX - targetX, 3), // 打擊框中心減落點，單位同 targetX
    errorY: toNumber(swing?.directionY - targetY, 3),
    power: toNumber(swing?.power, 3),
    stance: room.stance ?? 0, // 打者的站位 -4 到 4，正數靠近本壘；加入這一欄之前的紀錄沒有，分析時當 0
    outcome,
    inPlay: play !== undefined,
  };
}

module.exports = { toSwingRecord };
