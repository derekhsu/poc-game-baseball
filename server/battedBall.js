// server/battedBall.js
// 擊球模型與守備判定：由揮棒誤差算出球怎麼飛、落在哪裡、結果是什麼。純函式，沒有亂數。
// 飛行含空氣阻力與後旋升力，沒有公式解：以固定步長積分一次，所有判定都從這條路徑讀，
// 用戶端照著取樣後的路徑畫（play.path），不另外計算。只有前後與高低，方向整段不變（沒有側旋）。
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
  { id: '3B', angle: -34, dist: 27, r: 3.5 },
  { id: 'SS', angle: -13, dist: 29, r: 3.5 },
  { id: '2B', angle: 13, dist: 29, r: 3.5 },
  { id: '1B', angle: 34, dist: 27, r: 3.5 },
  { id: 'LF', angle: -35, dist: 56, r: 8.5 },
  { id: 'CF', angle: -14, dist: 60, r: 8.5 },
  { id: 'RF', angle: 22, dist: 56, r: 8.5 },
];

// 真實物理等比例縮小：長度 0.625 倍、時間 0.6 倍，軌跡形狀與真實相同
const SCALE = { length: 0.625, time: 0.6 };
const BALL = { radius: 0.0366, mass: 0.145 }; // 公尺、公斤
const AIR_DENSITY = 1.2;
const AIR = (0.5 * AIR_DENSITY * Math.PI * BALL.radius ** 2) / BALL.mass / SCALE.length; // 1/公尺（縮放後）

const BAT = {
  fairTiming: 0.3, // 時機誤差到這裡（75 毫秒）剛好打到界外線
  angle: 21, // 完美擊中的仰角
  angleSpan: 32, // 球在打擊框上下緣時，仰角加減的度數
  speed: 36,
  speedPower: 19, // 蓄滿時增加的初速
  spin: 1800, // 完美擊中的後旋（每分鐘轉數）；負數是上旋
  spinSpan: 1500, // 球在打擊框上下緣時，後旋加減的轉數：打中球的下緣後旋多
  lossX: 0.2, // 左右、高低、時機誤差各自降低初速的比例
  lossY: 0.3,
  lossT: 0.2,
  gravity: (9.81 * SCALE.length) / SCALE.time ** 2,
  drag: 0.35, // 阻力係數
  reach: 2.2, // 內野手搆得到的高度
  popUpAngle: 25, // 落在內野時，仰角到這裡算高飛球
  wallGap: 0.5, // 打到牆的球停在牆腳前這麼遠
  rollKeep: 0.8, // 第一次落地保留的水平速度 = max(0.8 − 1.3·sin(入射角), 0.35)
  rollLoss: 1.3,
  rollMin: 0.35,
  rollDecel: 10,
  bounceUp: 0.45, // 每次落地，垂直速度剩這個比例
  bounceKeep: 0.85, // 第二次起，每次落地保留的水平速度
  bounceMin: 0.15, // 彈起高度不到這麼多就改成滾動
  maxBounces: 3,
};

const STEP = 1 / 240; // 積分步長（秒）
const SAMPLE = 0.05; // path 的取樣間隔（秒），client/src/scene/battedBall.js 有同一個值
const MAX_SEC = 15; // 保險：任何一球都遠短於此

// 好球帶中心離地與半高，用來把 targetY 換成擊球高度。與 client/src/scene/strikeZone.js 相同（測試會比對）
const ZONE_CENTER_Y = 0.85;
const ZONE_HALF_HEIGHT = 0.35;

const RAD = Math.PI / 180;

/** 這一球落點的高度（公尺），也就是擊球高度 */
function getContactHeight(targetY) {
  return ZONE_CENTER_Y + targetY * ZONE_HALF_HEIGHT;
}

/**
 * 球離棒時的方向、仰角、初速與後旋。
 * @param {object} swing
 * @param {number} swing.timingError timing − 1；負為揮早，右打者往左外野拉
 * @param {number} swing.missX 框中心減球心，除以打擊框半寬（-1 到 1）；只降低初速，不影響方向
 * @param {number} swing.missY 球心減框中心，除以打擊框半高（-1 到 1）；正為擊中球的下緣，球往上飛
 * @param {number} swing.power 蓄力 0–1
 * @returns {{ direction: number, angle: number, speed: number, spin: number }}
 */
function getLaunch({ timingError, missX, missY, power }) {
  const t = timingError / BAT.fairTiming;
  const quality = 1 - BAT.lossX * missX ** 2 - BAT.lossY * missY ** 2 - BAT.lossT * Math.min(t * t, 1);
  return {
    direction: FIELD.foulAngle * t,
    angle: BAT.angle + BAT.angleSpan * missY,
    speed: (BAT.speed + BAT.speedPower * power) * quality,
    spin: BAT.spin + BAT.spinSpan * missY,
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

const isInside = (circle, dist) => Math.abs(dist - circle.along) <= circle.half;

// 前進 dt 秒後的狀態，d 是離本壘的水平距離。phase：air 在空中、roll 貼地滾、drop 撞牆後落下
function advance(state, dt, spin) {
  const { phase, d, y, vd, vy } = state;
  if (phase === 'roll') {
    const rolled = Math.min(dt, vd / BAT.rollDecel);
    return { ...state, d: d + vd * rolled - (BAT.rollDecel * rolled ** 2) / 2, vd: vd - BAT.rollDecel * rolled };
  }
  if (phase === 'drop') {
    return { ...state, y: y + vy * dt - (BAT.gravity * dt * dt) / 2, vy: vy - BAT.gravity * dt };
  }
  const v = Math.hypot(vd, vy);
  // 升力只在第一次落地前：觸地後旋轉就當作沒有了
  const rim = (BALL.radius * Math.abs(spin) * 2 * Math.PI * SCALE.length) / (60 * SCALE.time);
  const ratio = state.landed || v === 0 ? 0 : rim / v;
  const lift = (Math.sign(spin) * ratio) / (0.4 + 2.32 * ratio);
  const nextVd = vd + AIR * v * (-BAT.drag * vd - lift * vy) * dt;
  const nextVy = vy + (AIR * v * (-BAT.drag * vy + lift * vd) - BAT.gravity) * dt;
  return { ...state, d: d + nextVd * dt, y: y + nextVy * dt, vd: nextVd, vy: nextVy };
}

// 步內的某個比例，位置與速度都以直線內插
function between(from, to, ratio) {
  const mix = (key) => from[key] + (to[key] - from[key]) * ratio;
  return { ...from, d: mix('d'), y: mix('y'), vd: mix('vd'), vy: mix('vy') };
}

// 還沒落地的球到達牆面時的高度
function heightAtFence(state, spin) {
  let previous = state;
  for (let t = 0; t < 1; t += STEP) {
    const next = advance(previous, STEP, spin);
    if (next.d >= FIELD.fence) return between(previous, next, (FIELD.fence - previous.d) / (next.d - previous.d)).y;
    if (next.y <= 0) break;
    previous = next;
  }
  return 0;
}

/**
 * 積分出整條路徑並判定。
 * @returns {{ outcome: string, by: string | null, decidedSec: number, rollSpeed: number, landSec: number | null,
 *   trace: { t: number, d: number, y: number, landed?: boolean, knot?: boolean }[] }}
 *   trace 是每一步的位置；landed 是落地點，knot 是其他要保留的轉折點（撞牆）
 */
function simulate({ direction, angle, speed, spin = BAT.spin }, height) {
  const isFoul = Math.abs(direction) >= FIELD.foulAngle;
  const circles = isFoul ? [] : FIELDERS.map((fielder) => crossCircle(direction, fielder))
    .filter(Boolean)
    .sort((a, b) => a.along - b.along);
  const infielders = circles.filter((c) => c.isInfielder);
  const outfielders = circles.filter((c) => !c.isInfielder);
  const wallFoot = FIELD.fence - BAT.wallGap;

  let state = {
    phase: 'air', landed: false, d: 0, y: height, vd: speed * Math.cos(angle * RAD), vy: speed * Math.sin(angle * RAD),
  };
  let t = 0;
  let bounces = 0;
  let landSec = null;
  let rollSpeed = 0;
  let handler = null; // 正在處理這一球的內野手
  let isHomeRun = false;
  let fenceSec = null;
  let hitSec = null; // 安打確定的時刻
  const trace = [{ t, d: 0, y: height }];

  const done = (outcome, by = null) => ({
    outcome, by, rollSpeed, landSec, trace,
    decidedSec: outcome === 'home_run' ? fenceSec : outcome === 'hit' ? hitSec : t,
  });
  const record = (flags) => {
    const last = trace.at(-1);
    if (t - last.t < 1e-9) Object.assign(last, { d: state.d, y: state.y }, flags);
    else trace.push({ t, d: state.d, y: state.y, ...flags });
  };

  while (t < MAX_SEC) {
    let next = advance(state, STEP, spin);

    // 這一步裡最早發生的事件：落地、到牆腳、滾到外野手的圈邊、內野手接到圈心
    let ratio = 1;
    let event = null;
    const consider = (name, at) => {
      if (at >= 0 && at < ratio + 1e-12) {
        ratio = Math.min(at, 1);
        event = name;
      }
    };
    const reaching = (dist) => (state.d < dist && next.d >= dist ? (dist - state.d) / (next.d - state.d) : -1);
    if (state.phase !== 'roll' && next.y <= 0) consider('ground', state.y / (state.y - next.y));
    if (!isFoul && !isHomeRun && state.phase !== 'drop') consider('wall', reaching(wallFoot));
    if (state.phase === 'roll') outfielders.forEach((c) => consider('pickUp', reaching(c.along - c.half)));
    if (handler) consider('handled', reaching(handler.along));

    next = between(state, next, ratio);
    // 過牆與滾出內野的時刻在步內內插，才不會晚半步
    const passedAt = (dist) => t + STEP * ratio * Math.min(Math.max((dist - state.d) / (next.d - state.d || 1), 0), 1);
    if (fenceSec === null && isHomeRun && next.d >= FIELD.fence) fenceSec = passedAt(FIELD.fence);
    if (hitSec === null && landSec !== null && next.d >= FIELD.infield) hitSec = passedAt(FIELD.infield);
    t += STEP * ratio;
    state = next;

    if (event === 'wall') {
      if (landSec === null && heightAtFence(state, spin) > FIELD.fenceHeight) {
        isHomeRun = true;
      } else {
        hitSec ??= t;
        state = { ...state, phase: state.phase === 'roll' ? 'roll' : 'drop', vd: 0, vy: Math.min(state.vy, 0) };
        record({ knot: true });
        if (state.phase === 'roll') return done('hit');
        continue;
      }
    }

    if (event === 'ground') {
      state = { ...state, y: 0 };
      record({ landed: true });
      if (handler && landSec === null) return done('fly_out', handler.id); // 落地前就碰到，仍算接殺
      const isFirst = landSec === null;
      if (isFirst) landSec = t;
      if (state.phase === 'drop') return done('hit');
      if (isHomeRun) return done('home_run');
      if (isFoul) return done('foul');
      if (isFirst) {
        const catcher = circles.find((c) => isInside(c, state.d));
        if (catcher) return done('fly_out', catcher.id);
        if (state.d < FIELD.infield && angle >= BAT.popUpAngle) return done('fly_out', 'infield');
        if (state.d >= FIELD.infield) hitSec = t;
      }
      // 落下的角度越陡，第一次落地損失的速度越多
      const impact = Math.atan2(-state.vy, state.vd);
      const keep = isFirst ? Math.max(BAT.rollKeep - BAT.rollLoss * Math.sin(impact), BAT.rollMin) : BAT.bounceKeep;
      const vy = -state.vy * BAT.bounceUp;
      const vd = Math.max(state.vd * keep, 0);
      if (isFirst) rollSpeed = vd;
      const isRolling = bounces >= BAT.maxBounces || vy ** 2 / (2 * BAT.gravity) < BAT.bounceMin;
      bounces += 1;
      state = { ...state, landed: true, phase: isRolling ? 'roll' : 'air', vd, vy: isRolling ? 0 : vy };
    } else {
      record();
    }

    // 內野手：球在圈內而且夠低就處理掉，走到最接近圈心的地方。安打已經確定的球不再處理
    if (!handler && hitSec === null) {
      handler = infielders.find((c) => isInside(c, state.d) && state.y <= BAT.reach) ?? null;
    }
    const outOfReach = handler && state.y > BAT.reach;
    if (handler && (event === 'handled' || outOfReach || state.d >= handler.along)) {
      return done(landSec === null ? 'fly_out' : 'ground_out', handler.id);
    }

    if (state.phase === 'roll') {
      if (outfielders.some((c) => isInside(c, state.d) || event === 'pickUp')) return done('hit');
      if (state.vd <= 1e-9) {
        if (handler) return done('ground_out', handler.id);
        return hitSec === null ? done('ground_out', 'infield') : done('hit');
      }
    }
  }
  return done('hit');
}

const toCm = (meters) => Math.max(Math.round(meters * 100), 0);

/**
 * 給用戶端畫球的取樣路徑：d、y 是每 0.05 秒的距離與高度（公分），
 * knots 是落地、撞牆與終點的 [毫秒, 距離, 高度]，彈跳的轉折才不會被直線內插削掉。
 */
function samplePath(trace) {
  const end = trace.at(-1);
  const d = [];
  const y = [];
  let next = 1; // trace 依時間排序，取樣點往後找就好
  for (let i = 0; i * SAMPLE < end.t - 1e-9; i += 1) {
    const t = i * SAMPLE;
    while (trace[next].t < t) next += 1;
    const [a, b] = [trace[next - 1], trace[next]];
    const ratio = (t - a.t) / (b.t - a.t);
    d.push(toCm(a.d + (b.d - a.d) * ratio));
    y.push(toCm(a.y + (b.y - a.y) * ratio));
  }
  const knots = trace
    .filter((point) => point === end || point.landed || point.knot)
    .map((point) => [Math.round(point.t * 1000), toCm(point.d), toCm(point.y)]);
  return { d, y, knots };
}

/**
 * 由離棒狀態判定結果，並算出兩端畫球要用的路徑。
 * @param {{ direction: number, angle: number, speed: number, spin?: number }} launch getLaunch 的結果
 * @param {number} height 擊球高度（公尺）
 * @returns {{ outcome: 'foul'|'fly_out'|'ground_out'|'hit'|'home_run', dist: number, play: object, trace: object[] }}
 *   dist 是球最後離本壘的距離；dist 與 trace 只給測試用。play 隨 hit:result 送出：
 *   sec 是結果確定的時刻；airSec 是第一次落地（或被接到）的時刻，球最晚動到 airSec + rollSec；
 *   by 是接到球的守備員，整片內野為 'infield'。path 以外的欄位保留給部署前開著的舊網頁
 */
function resolveBattedBall(launch, height) {
  const { outcome, by, trace, landSec, rollSpeed, decidedSec } = simulate(launch, height);
  const end = trace.at(-1);
  const airSec = landSec ?? end.t;
  const rollSec = end.t - airSec;
  const { direction, angle, speed, spin = BAT.spin } = launch;
  return {
    outcome,
    dist: end.d,
    trace,
    play: {
      direction, angle, speed, spin, height, airSec,
      // 舊網頁以「初速 rollSpeed、每秒減 10」畫滾動，這個值讓它剛好停下，不會往回滾
      rollSpeed: rollSpeed > 0 ? Math.max(rollSpeed, rollSec * BAT.rollDecel) : 0,
      rollSec,
      sec: Math.min(decidedSec ?? end.t, end.t),
      by,
      path: samplePath(trace),
    },
  };
}

module.exports = { FIELD, FIELDERS, BAT, getContactHeight, getLaunch, resolveBattedBall };
