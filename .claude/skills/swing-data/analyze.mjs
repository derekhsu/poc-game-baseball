// .claude/skills/swing-data/analyze.mjs
// 整理線上版的揮棒紀錄：每場結果、每位打者的偏差、沒打中的原因，以及放寬判定會多打中幾球。
//   node .claude/skills/swing-data/analyze.mjs <紀錄.jsonl> [--exclude 比賽編號開頭,...] [--pitches]
// 打擊框與好球帶從 client/src 取值；時機的門檻在 server/gameEngine.js，沒有匯出，下方有核對。

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { getSwingZone } from '../../../client/src/scene/hitZone.js';
import { STRIKE_ZONE } from '../../../client/src/scene/strikeZone.js';

const TIMING_LIMIT_MS = 125; // server/gameEngine.js 的 FOUL_TIMING
const REASONS = ['打中飛出', '擦棒', '時機差太多', '只有左右偏', '只有高低偏', '左右高低都偏'];

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { exclude: { type: 'string', default: '' }, pitches: { type: 'boolean', default: false } },
});
if (positionals.length !== 1) throw new Error('用法：node analyze.mjs <紀錄.jsonl> [--exclude 編號,...] [--pitches]');

const all = readFileSync(positionals[0], 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const excluded = options.exclude.split(',').filter(Boolean);
const rows = all.filter((row) => !excluded.some((id) => row.match.startsWith(id)));

const toCm = (value, half) => Math.round(value * half * 100);
const xCm = (row) => toCm(row.errorX, STRIKE_ZONE.halfWidth);
const yCm = (row) => toCm(row.errorY, STRIKE_ZONE.halfHeight);
const stanceOf = (row) => row.stance ?? 0; // 加入站位之前的紀錄沒有這一欄
function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return Math.round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
}
function countBy(items, key) {
  const counts = {};
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  return Object.entries(counts).map(([name, n]) => `${name} ${n}`).join('、') || '無';
}

/** 這一揮的結果或沒打中的原因；boxScale、timingScale 用來估計放寬判定的效果 */
function classify(row, boxScale = 1, timingScale = 1) {
  const zone = getSwingZone(row.power);
  const [hitX, hitY] = [zone.hitX * boxScale, zone.hitY * boxScale];
  const [foulX, foulY] = [hitX + zone.foulX - zone.hitX, hitY + zone.foulY - zone.hitY]; // 擦棒的寬度不變
  const [x, y] = [Math.abs(row.errorX), Math.abs(row.errorY)];
  if (Math.abs(row.timingMs) >= TIMING_LIMIT_MS * timingScale) return '時機差太多';
  if (x < hitX && y < hitY) return '打中飛出';
  if (x < foulX && y < foulY) return '擦棒';
  if (x < foulX) return '只有高低偏';
  if (y < foulY) return '只有左右偏';
  return '左右高低都偏';
}

function summarize(name, group) {
  if (!group.length) return;
  const swings = group.filter(isValidSwing);
  console.log(`${name}：${group.length} 球，揮 ${swings.length} 次；${countBy(group, (row) => row.outcome)}`);
  console.log(`  站位（正數靠近本壘）的球數：${countBy(group, stanceOf)}`);
  if (!swings.length) return;
  const early = swings.filter((row) => row.timingMs <= -TIMING_LIMIT_MS).length;
  const late = swings.filter((row) => row.timingMs >= TIMING_LIMIT_MS).length;
  const high = swings.filter((row) => row.errorY > 0).length;
  console.log(
    `  時機中位 ${median(swings.map((row) => row.timingMs))} 毫秒（太早 ${early}、太晚 ${late}）；` +
      `瞄準中位 左右 ${median(swings.map(xCm))}、高低 ${median(swings.map(yCm))} 公分（偏高 ${high} 次）`,
  );
  console.log(`  ${REASONS.map((reason) => [reason, swings.filter((row) => classify(row) === reason).length]).filter(([, n]) => n).map(([reason, n]) => `${reason} ${n}`).join('、')}`);
}

// 內容由用戶端送來，欄位不合法時伺服器記為 null，這種揮棒不列入偏差統計
const isValidSwing = (row) =>
  row.swung && [row.timingMs, row.errorX, row.errorY, row.power].every((value) => Number.isFinite(value));

console.log(`共 ${all.length} 球，排除 ${all.length - rows.length} 球，分析 ${rows.length} 球`);
if (!rows.length) process.exit(0);
console.log(`期間（UTC）：${rows[0].time} 到 ${rows.at(-1).time}`);

for (const [match, group] of Map.groupBy(rows, (row) => row.match)) {
  console.log(`\n== 比賽 ${match.slice(0, 8)}（${group[0].time.slice(5, 16)} UTC）`);
  if (options.pitches) {
    for (const row of group) {
      const swing = isValidSwing(row)
        ? `揮 ${row.timingMs} 毫秒，偏 (${xCm(row)}, ${yCm(row)}) 公分，蓄力 ${row.power}，${classify(row)}`
        : row.swung ? '揮棒內容不合法' : '不揮';
      console.log(`  ${row.batter} ${row.pitch} 力道 ${row.speed} 落點 (${row.targetX}, ${row.targetY}) 站位 ${stanceOf(row)}；${swing} → ${row.outcome}`);
    }
  }
  for (const batter of ['host', 'guest']) summarize(batter, group.filter((row) => row.batter === batter));
}

console.log('');
summarize('合計', rows);
const isStrike = (row) => Math.abs(row.targetX) <= 1 && Math.abs(row.targetY) <= 1;
for (const [name, group] of [['好球', rows.filter(isStrike)], ['壞球', rows.filter((row) => !isStrike(row))]]) {
  console.log(`${name} ${group.length} 球，揮 ${group.filter((row) => row.swung).length} 次`);
}
console.log(`球種：${countBy(rows, (row) => row.pitch)}`);

const swings = rows.filter(isValidSwing);
console.log('\n放寬判定的估計（以同樣的揮棒重算，不含玩家因此改變打法）：');
for (const [name, box, timing] of [['現在', 1, 1], ['打擊框放大 20%', 1.2, 1], ['打擊框放大 40%', 1.4, 1], ['時機放寬 40%', 1, 1.4]]) {
  console.log(`  ${name}：${swings.filter((row) => classify(row, box, timing) === '打中飛出').length} / ${swings.length} 球飛出去`);
}

// 用紀錄中伺服器的判定核對這裡的分類。不符表示判定規則改過，舊紀錄與新紀錄不可混在一起分析
const mismatched = swings.filter((row) => (classify(row) === '打中飛出') !== row.inPlay);
if (mismatched.length) {
  console.log(`\n注意：${mismatched.length} 次揮棒的分類與伺服器的判定不同，請先確認判定規則是否改過`);
  process.exitCode = 1;
}
