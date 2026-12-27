// server/battedBall.js
// 擊球模型與守備判定：由揮棒誤差算出球怎麼飛、落在哪裡、結果是什麼。純函式，沒有亂數。
// 座標與場景相同（公尺）：本壘在原點，中外野朝 -z，左外野在 -x。角度以度為單位，負為左側。

// 球場與守備員。client/src/scene/battedBall.js 有同一份用來畫球場，要一起改（測試會比對）
const FIELD = {
  foulAngle: 45, // 界外線與中線的夾角
  fence: 75, // 全壘打牆：以本壘為圓心的圓弧
  fenceHeight: 2.5,
  infield: 30, // 球停在這個距離內就是出局
};
// dist 為離本壘的距離，r 為守備半徑；守備員不跑動。外野整體偏左，讓中線留空
const FIELDERS = [
  { id: '3B', angle: -34, dist: 27, r: 3.2 },
  { id: 'SS', angle: -13, dist: 29, r: 3.2 },
  { id: '2B', angle: 13, dist: 29, r: 3.2 },
  { id: '1B', angle: 34, dist: 27, r: 3.2 },
  { id: 'LF', angle: -35, dist: 56, r: 9.5 },
  { id: 'CF', angle: -14, dist: 60, r: 9.5 },
  { id: 'RF', angle: 22, dist: 56, r: 9.5 },
];

const BAT = {
  fairTiming: 0.3, // 時機誤差到這裡（75 毫秒）剛好打到界外線
  angle: 20, // 完美擊中的仰角
  angleSpan: 34, // 球在打擊框上下緣時，仰角加減的度數
  speed: 42,
  speedPower: 17, // 蓄滿時增加的初速
  lossX: 0.2, // 左右、高低、時機誤差各自降低初速的比例
  lossY: 0.3,
  lossT: 0.2,
  gravity: 25, // 刻意比真實大，初速也配合調高：距離不變、飛行時間變短
  reach: 2.2, // 內野手搆得到的高度
  popUpAngle: 25, // 落在內野時，仰角到這裡算高飛球
  wallGap: 0.5, // 打到牆的球停在牆腳前這麼遠
  rollKeep: 0.8, // 落地後保留的水平速度 = max(0.8 − 1.3·sin(入射角), 0.35)
  rollLoss: 1.3,
  rollMin: 0.35,
  rollDecel: 10,
};

// 好球帶中心離地與半高，用來把 targetY 換成擊球高度。與 client/src/scene/strikeZone.js 相同（測試會比對）
const ZONE_CENTER_Y = 0.85;
const ZONE_HALF_HEIGHT = 0.35;

const RAD = Math.PI / 180;

/** 這一球落點的高度（公尺），也就是擊球高度 */
function getContactHeight(targetY) {
  return ZONE_CENTER_Y + targetY * ZONE_HALF_HEIGHT;
}

/**
 * 球離棒時的方向、仰角與初速。
 * @param {object} swing
 * @param {number} swing.timingError timing − 1；負為揮早，右打者往左外野拉
 * @param {number} swing.missX 框中心減球心，除以打擊框半寬（-1 到 1）；只降低初速，不影響方向
 * @param {number} swing.missY 球心減框中心，除以打擊框半高（-1 到 1）；正為擊中球的下緣，球往上飛
 * @param {number} swing.power 蓄力 0–1
 * @returns {{ direction: number, angle: number, speed: number }}
 */
function getLaunch({ timingError, missX, missY, power }) {
  const t = timingError / BAT.fairTiming;
  const quality = 1 - BAT.lossX * missX ** 2 - BAT.lossY * missY ** 2 - BAT.lossT * Math.min(t * t, 1);
  return {
    direction: FIELD.foulAngle * t,
    angle: BAT.angle + BAT.angleSpan * missY,
    speed: (BAT.speed + BAT.speedPower * power) * quality,
  };
}

// 球的路線與守備圈的關係：along 是最接近圈心時離本壘的距離，half 是路線在圈內的半長；沒經過為 null
function crossCircle(direction, fielder) {
  const off = (fielder.angle - direction) * RAD;
  const along = fielder.dist * Math.cos(off);
  const aside = Math.abs(fielder.dist * Math.sin(off));
  if (aside > fielder.r) return null;
  return { along, half: Math.sqrt(fielder.r ** 2 - aside ** 2), id: fielder.id, isInfielder: fielder.dist < FIELD.infield };
}

/**
 * 由離棒狀態判定結果，並算出兩端畫球要用的路徑。
 * @param {{ direction: number, angle: number, speed: number }} launch getLaunch 的結果
 * @param {number} height 擊球高度（公尺）
 * @returns {{ outcome: 'foul'|'fly_out'|'ground_out'|'hit'|'home_run', dist: number, play: object }}
 *   dist 是球最後離本壘的距離，只給測試用；play 隨 hit:result 送出：
 *   sec 是結果確定的時刻，球最晚動到 airSec + rollSec；by 是接到球的守備員，整片內野為 'infield'
 */
function resolveBattedBall({ direction, angle, speed }, height) {
  const { gravity, rollDecel } = BAT;
  const vy = speed * Math.sin(angle * RAD);
  const vh = speed * Math.cos(angle * RAD);
  const landSec = (vy + Math.sqrt(vy * vy + 2 * gravity * height)) / gravity;
  const landDist = vh * landSec;
  const heightAt = (dist) => height + vy * (dist / vh) - (gravity * (dist / vh) ** 2) / 2;

  // 預設球在 dist 處落地或被接到，不滾動
  const finish = (outcome, dist, fields) => ({
    outcome,
    dist,
    play: { direction, angle, speed, height, airSec: dist / vh, rollSpeed: 0, rollSec: 0, sec: dist / vh, by: null, ...fields },
  });

  if (Math.abs(direction) >= FIELD.foulAngle) return finish('foul', landDist);

  const crossed = FIELDERS.map((fielder) => crossCircle(direction, fielder))
    .filter(Boolean)
    .sort((a, b) => a.along - b.along);
  const infielders = crossed.filter((c) => c.isInfielder);

  // 低平球在落地前經過內野手，搆得到就接殺
  const liner = infielders.find((c) => landDist > c.along && heightAt(c.along) <= BAT.reach);
  if (liner) return finish('fly_out', liner.along, { by: liner.id });

  if (landDist > FIELD.fence && heightAt(FIELD.fence) > FIELD.fenceHeight) {
    return finish('home_run', landDist, { sec: FIELD.fence / vh });
  }

  const wallFoot = FIELD.fence - BAT.wallGap;
  if (landDist > wallFoot) {
    // 打到牆當成直接落在牆腳前：改送剛好落在那裡的初速，畫面不必處理撞牆
    const tan = Math.tan(angle * RAD);
    const cos = Math.cos(angle * RAD);
    const wallSpeed = Math.sqrt((gravity * wallFoot ** 2) / (2 * cos * cos * (height + wallFoot * tan)));
    const airSec = wallFoot / (wallSpeed * cos);
    return finish('hit', wallFoot, { speed: wallSpeed, airSec, sec: airSec });
  }

  const catcher = crossed.find((c) => Math.abs(landDist - c.along) <= c.half);
  if (catcher) return finish('fly_out', landDist, { by: catcher.id });
  if (landDist < FIELD.infield && angle >= BAT.popUpAngle) return finish('fly_out', landDist, { by: 'infield' });

  // 落地後滾動：落下的角度越陡，損失的速度越多。內外野用同一條規則
  const impact = Math.atan2(gravity * landSec - vy, vh);
  const rollSpeed = vh * Math.max(BAT.rollKeep - BAT.rollLoss * Math.sin(impact), BAT.rollMin);
  const freeDist = landDist + rollSpeed ** 2 / (2 * rollDecel); // 沒有人擋時停下的地方
  const rollSecTo = (dist) =>
    (rollSpeed - Math.sqrt(Math.max(rollSpeed ** 2 - 2 * rollDecel * (dist - landDist), 0))) / rollDecel;
  const roll = (outcome, dist, decidedDist, by = null) =>
    finish(outcome, dist, { airSec: landSec, rollSpeed, rollSec: rollSecTo(dist), sec: landSec + rollSecTo(decidedDist), by });

  if (landDist < FIELD.infield) {
    const fielder = infielders.find((c) => c.along + c.half > landDist && c.along - c.half <= freeDist);
    if (fielder) {
      const dist = Math.min(Math.max(fielder.along, landDist), freeDist);
      return roll('ground_out', dist, dist, fielder.id);
    }
    if (freeDist < FIELD.infield) return roll('ground_out', freeDist, freeDist, 'infield');
  }

  // 安打：滾到停下、滾到牆腳，或滾到外野手的圈邊被撿起；落在外野或滾出內野時結果就確定
  const pickUp = crossed.find((c) => !c.isInfielder && c.along - c.half > landDist);
  const dist = Math.min(freeDist, wallFoot, pickUp ? pickUp.along - pickUp.half : Infinity);
  return roll('hit', dist, Math.max(landDist, FIELD.infield));
}

module.exports = { FIELD, FIELDERS, BAT, getContactHeight, getLaunch, resolveBattedBall };
