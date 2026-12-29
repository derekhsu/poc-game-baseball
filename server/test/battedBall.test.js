// server/test/battedBall.test.js
// 擊球模型與守備判定（擊球規格第 2、3 節）。距離為公尺、角度為度、時間為秒。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { FIELD, FIELDERS, BAT, getContactHeight, getLaunch, resolveBattedBall } = require('../battedBall');

const PLAY_KEYS = ['airSec', 'angle', 'by', 'direction', 'height', 'path', 'rollSec', 'rollSpeed', 'sec', 'speed', 'spin'];

// 以離棒狀態打一球；未指定時為正中方向、擊球高度 0.85 公尺
function bat({ direction = 0, angle = 20, speed = 42, height = 0.85, spin = 1800 } = {}) {
  return resolveBattedBall({ direction, angle, speed, spin }, height);
}

// 以揮棒誤差打一球；未指定時三項都完美、未蓄力
function swing({ timingError = 0, missX = 0, missY = 0, power = 0, height = 0.85 } = {}) {
  return resolveBattedBall(getLaunch({ timingError, missX, missY, power }), height);
}

// 以指定仰角剛好第一次落在 dist 公尺處的初速（有阻力，沒有公式解，用二分法）
function speedFor(dist, angle, height = 0.85) {
  let low = 1;
  let high = 80;
  for (let i = 0; i < 50; i += 1) {
    const mid = (low + high) / 2;
    if (firstLanding(bat({ angle, speed: mid, height })) < dist) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

// 第一次落地的距離；trace 是伺服器積分出的完整路徑
function firstLanding({ trace }) {
  return (trace.find((point) => point.landed) ?? trace.at(-1)).d;
}

// 路徑經過 dist 公尺處的高度
function heightAt({ trace }, dist) {
  const next = trace.findIndex((point) => point.d >= dist);
  const [a, b] = [trace[next - 1], trace[next]];
  return a.y + ((b.y - a.y) * (dist - a.d)) / (b.d - a.d);
}

function near(actual, expected, tolerance, message = '') {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message} 實際 ${actual}，預期 ${expected}`);
}

function importClient(file) {
  return import(pathToFileURL(path.join(__dirname, '../../client/src/scene', file)));
}

const BASE = { timingError: 0, missX: 0, missY: 0, power: 0 };

describe('getLaunch', () => {
  it('三項都完美：正中方向，仰角、初速與後旋取基準值，蓄力只加初速', () => {
    for (const power of [0, 0.5, 1]) {
      assert.deepEqual(getLaunch({ ...BASE, power }), {
        direction: 0, angle: BAT.angle, speed: BAT.speed + BAT.speedPower * power, spin: 1800,
      });
    }
  });

  it('揮早往左外野（負）、揮晚往右外野（正），75 毫秒為 45 度', () => {
    near(getLaunch({ ...BASE, timingError: -0.3 }).direction, -45, 1e-9);
    near(getLaunch({ ...BASE, timingError: -0.1 }).direction, -15, 1e-9);
    near(getLaunch({ ...BASE, timingError: 0.1 }).direction, 15, 1e-9);
  });

  it('missY 為正（打中球的下緣）仰角與後旋都變大', () => {
    const high = getLaunch({ ...BASE, missY: 1 });
    const low = getLaunch({ ...BASE, missY: -1 });
    assert.equal(high.angle, BAT.angle + BAT.angleSpan);
    assert.equal(low.angle, BAT.angle - BAT.angleSpan);
    assert.equal(high.spin, 3300);
    assert.equal(low.spin, 300);
  });

  it('左右、高低與時機誤差只降低初速，不影響方向；正負對稱', () => {
    const full = getLaunch(BASE).speed;
    for (const missX of [0.8, -0.8]) {
      const launch = getLaunch({ ...BASE, missX });
      assert.equal(launch.direction, 0);
      near(launch.speed, full * (1 - 0.2 * 0.64), 1e-9);
    }
    near(getLaunch({ ...BASE, missY: 0.5 }).speed, full * 0.925, 1e-9);
    near(getLaunch({ ...BASE, timingError: 0.15 }).speed, full * 0.95, 1e-9);
    near(getLaunch({ ...BASE, timingError: 0.49 }).speed, full * 0.8, 1e-9);
  });
});

describe('飛行', () => {
  it('阻力與後旋升力：重現原型的最高點、滯空與落點', () => {
    // [初速, 仰角, 後旋, 最高, 滯空, 落點]
    for (const [speed, angle, spin, apex, airSec, landing] of [
      [36, 22, 1800, 7.5, 2.13, 52],
      [41.7, 30, 2175, 15.6, 3.07, 69],
      [45.3, 38, 2550, 24.5, 3.75, 74],
    ]) {
      const result = bat({ speed, angle, spin });
      near(Math.max(...result.trace.map((point) => point.y)), apex, 0.2, `${angle} 度最高點`);
      near(result.play.airSec, airSec, 0.05, `${angle} 度滯空`);
      near(firstLanding(result), landing, 1, `${angle} 度落點`);
    }
  });

  it('後旋越多飛得越久；上旋掉得快', () => {
    const [top, none, back] = [-1500, 0, 2500].map((spin) => bat({ speed: 38, angle: 30, spin }).play.airSec);
    assert.ok(top < none && none < back, `${top} ${none} ${back}`);
  });
});

describe('落地後', () => {
  it('打在球框最下緣的球，不論蓄力與擊球高度都滾不出內野', () => {
    for (let step = 0; step <= 10; step += 1) {
      for (const height of [0.29, 0.85, 1.41]) {
        assert.equal(swing({ missY: -1, power: step / 10, height }).outcome, 'ground_out', `蓄力 ${step / 10}`);
      }
    }
  });

  const landings = ({ trace }) => trace.filter((point) => point.landed);

  it('彈起越彈越低，之後滾動；彈跳最多 3 次', () => {
    const result = bat({ speed: 40, angle: 38 });
    const bounces = landings(result);
    assert.ok(bounces.length >= 2 && bounces.length <= 4, `落地 ${bounces.length} 次`);
    const peaks = bounces.slice(0, -1).map((from, i) =>
      Math.max(...result.trace.filter((p) => p.t >= from.t && p.t <= bounces[i + 1].t).map((p) => p.y)));
    peaks.forEach((peak, i) => {
      assert.ok(peak >= 0.15, `彈起 ${peak}`);
      if (i > 0) assert.ok(peak < peaks[i - 1]);
    });
    const last = bounces.at(-1);
    assert.ok(result.trace.filter((p) => p.t > last.t).every((p) => p.y === 0), '之後貼地滾');
  });
});

describe('resolveBattedBall 的判定順序', () => {
  it('方向角達到 45 度為界外，44.9 度不是；兩側相同', () => {
    for (const side of [-1, 1]) {
      assert.equal(bat({ direction: side * 45 }).outcome, 'foul');
      assert.notEqual(bat({ direction: side * 44.9 }).outcome, 'foul');
    }
  });

  it('界外優先於其他規則，只飛到第一次落地', () => {
    for (const fields of [{ angle: 50, speed: 24 }, { angle: 35, speed: 59 }]) {
      const { outcome, play, dist } = bat({ direction: 60, ...fields });
      assert.equal(outcome, 'foul');
      assert.equal(play.by, null);
      near(play.airSec + play.rollSec, play.airSec, 1e-9);
      assert.ok(dist > 0);
    }
  });

  it('還沒落地就經過內野手、高度在 2.2 公尺以下為接殺', () => {
    const low = bat({ direction: -13, angle: 8, speed: 40 });
    assert.deepEqual([low.outcome, low.play.by], ['fly_out', 'SS']);
    assert.ok(low.trace.at(-1).y > 0 && low.trace.at(-1).y <= BAT.reach, '在落地前接到');
    assert.ok(Math.abs(low.dist - 29) <= 3.2 + 1e-6);
  });

  it('高過 2.2 公尺就越過內野手', () => {
    const over = bat({ direction: -13, angle: 20, speed: 40 });
    assert.ok(heightAt(over, 25.8) > BAT.reach, '前提：到守備圈時已經太高');
    assert.notEqual(over.play.by, 'SS');
  });

  it('彈起後高過 2.2 公尺也越過內野手；彈得低才處理掉', () => {
    // 往地上猛砸的一球才彈得過內野手（實際打擊的仰角範圍到不了，這裡直接給離棒狀態）
    const high = bat({ direction: -13, angle: -40, speed: 80 });
    for (const dist of [25.5, 29, 32.5]) assert.ok(heightAt(high, dist) > BAT.reach, `前提：${dist} 公尺處太高`);
    assert.notEqual(high.play.by, 'SS');

    const low = bat({ direction: -13, angle: 8, speed: 30 });
    assert.deepEqual([low.outcome, low.play.by], ['ground_out', 'SS']);
  });

  it('到牆邊時高於 2.5 公尺為全壘打，結果在過牆時確定，球飛到落地', () => {
    const result = bat({ speed: 50, angle: 30 });
    assert.equal(result.outcome, 'home_run');
    assert.ok(heightAt(result, FIELD.fence) > FIELD.fenceHeight);
    assert.ok(result.dist > FIELD.fence);
    assert.ok(result.play.sec < result.play.airSec);
    near(result.trace.at(-1).y, 0, 1e-9);
  });

  it('低於牆高就撞牆：停在牆腳的安打', () => {
    // 找出剛好過牆的初速，稍微慢一點就撞牆
    let low = 30;
    let high = 60;
    for (let i = 0; i < 40; i += 1) {
      const mid = (low + high) / 2;
      if (bat({ speed: mid, angle: 20 }).outcome === 'home_run') high = mid;
      else low = mid;
    }
    const wall = bat({ speed: low - 0.01, angle: 20 });
    assert.equal(wall.outcome, 'hit');
    near(wall.dist, FIELD.fence - BAT.wallGap, 1e-9);
    near(wall.trace.at(-1).y, 0, 1e-9);
    assert.ok(wall.trace.every((point) => point.d <= FIELD.fence - BAT.wallGap + 1e-9));
    assert.ok(wall.play.sec <= wall.play.airSec + wall.play.rollSec + 1e-9);
  });

  it('落地後才到牆：停在牆腳，不算場地二壘打', () => {
    let found = 0;
    for (let speed = 40; speed < 60; speed += 0.25) {
      const result = bat({ speed, angle: 14 });
      const landed = result.trace.find((point) => point.landed);
      if (!landed || landed.d >= FIELD.fence - BAT.wallGap || result.dist < FIELD.fence - BAT.wallGap - 1e-6) continue;
      found += 1;
      assert.equal(result.outcome, 'hit');
      assert.ok(result.trace.every((point) => point.d <= FIELD.fence - BAT.wallGap + 1e-9));
    }
    assert.ok(found > 0);
  });

  it('直接落在外野手的圈內為接殺，圈外為安打', () => {
    // 左外野手在 56 公尺、半徑 8.5 公尺：47.5 到 64.5
    for (const [dist, outcome, by] of [
      [47.2, 'hit', null], [47.8, 'fly_out', 'LF'], [64.2, 'fly_out', 'LF'], [64.8, 'hit', null],
    ]) {
      const result = bat({ direction: -35, angle: 45, speed: speedFor(dist, 45) });
      assert.deepEqual([result.outcome, result.play.by], [outcome, by], `${dist} 公尺`);
    }
  });

  it('每名守備員的圈心都接得到高飛球', () => {
    for (const { id, angle, dist } of FIELDERS) {
      const { outcome, play } = bat({ direction: angle, angle: 45, speed: speedFor(dist, 45) });
      assert.deepEqual([outcome, play.by], ['fly_out', id]);
    }
  });

  it('內野高飛：落在內野空地、仰角 25 度以上為接殺，由整個內野接到', () => {
    const inside = bat({ angle: 45, speed: speedFor(29.8, 45) });
    assert.deepEqual([inside.outcome, inside.play.by], ['fly_out', 'infield']);
    assert.equal(bat({ angle: 45, speed: speedFor(30.2, 45) }).outcome, 'hit');

    assert.equal(bat({ angle: 25.1, speed: speedFor(15, 25.1) }).outcome, 'fly_out');
    assert.equal(bat({ angle: 24.9, speed: speedFor(15, 24.9) }).outcome, 'ground_out');
  });

  it('滾地球：內野手處理掉、停在內野都是出局，越過 30 公尺是安打', () => {
    const toFielder = bat({ direction: -13, angle: -5, speed: 40 });
    assert.deepEqual([toFielder.outcome, toFielder.play.by], ['ground_out', 'SS']);

    const stopped = bat({ angle: -7, speed: 25 });
    assert.deepEqual([stopped.outcome, stopped.play.by], ['ground_out', 'infield']);
    assert.ok(stopped.dist < FIELD.infield);
    near(stopped.play.sec, stopped.play.airSec + stopped.play.rollSec, 1e-9);

    const through = bat({ angle: -7, speed: 50 });
    assert.deepEqual([through.outcome, through.play.by], ['hit', null]);
    assert.ok(through.dist > FIELD.infield);
    assert.ok(through.play.sec < through.play.airSec + through.play.rollSec, '滾出內野就確定，球繼續滾');
  });

  it('外野安打滾到外野手的圈邊就停下，仍是安打', () => {
    const { outcome, dist, play } = bat({ direction: 22, angle: 8, speed: 40 });
    assert.deepEqual([outcome, play.by], ['hit', null]);
    near(dist, 56 - 8.5, 0.05);
  });
});

describe('打得準的回報', () => {
  it('正中球心、時機誤差 0 與 ±8 毫秒，任何蓄力都不會出局', () => {
    for (let step = 0; step <= 50; step += 1) {
      for (const timingError of [0, -0.032, 0.032]) {
        for (const targetY of [-1.6, -1, 0, 1, 1.6]) {
          const { outcome } = swing({ timingError, power: step / 50, height: getContactHeight(targetY) });
          assert.ok(outcome === 'hit' || outcome === 'home_run', `蓄力 ${step / 50}、時機 ${timingError}：${outcome}`);
        }
      }
    }
  });

  it('不蓄力打不出全壘打，蓄滿打得出來', () => {
    for (let timingError = -0.29; timingError < 0.3; timingError += 0.02) {
      for (let missY = -0.98; missY < 1; missY += 0.02) {
        assert.notEqual(swing({ timingError, missY }).outcome, 'home_run');
      }
    }
    assert.equal(swing({ power: 1 }).outcome, 'home_run');
  });
});

describe('回傳的資料', () => {
  // 涵蓋所有判定的格點
  const results = [];
  for (let timingError = -0.49; timingError < 0.5; timingError += 0.07) {
    for (let missX = -0.95; missX <= 0.95; missX += 0.95) {
      for (let missY = -0.98; missY <= 0.98; missY += 0.07) {
        for (const power of [0, 0.5, 1]) {
          for (const targetY of [-1.6, 0, 1.6]) {
            const input = { timingError, missX, missY, power, height: getContactHeight(targetY) };
            results.push({ input, result: swing(input) });
          }
        }
      }
    }
  }

  it('格點涵蓋五種結果', () => {
    const outcomes = new Set(results.map(({ result }) => result.outcome));
    assert.deepEqual([...outcomes].sort(), ['fly_out', 'foul', 'ground_out', 'hit', 'home_run']);
  });

  it('play 只有規格列出的欄位，時間與距離都是有限的非負數，且只有出局才有 by', () => {
    for (const { input, result: { outcome, dist, play } } of results) {
      const message = JSON.stringify(input);
      assert.deepEqual(Object.keys(play).sort(), PLAY_KEYS, message);
      for (const value of [dist, play.height, play.speed, play.airSec, play.rollSpeed, play.rollSec, play.sec]) {
        assert.ok(Number.isFinite(value) && value >= 0, message);
      }
      assert.ok(play.sec <= play.airSec + play.rollSec + 1e-9, message);
      assert.equal(play.by !== null, outcome.endsWith('_out'), message);
    }
  });

  it('path 是每 0.05 秒一點的整數公分，節點含落地點與真正的終點', () => {
    for (const { result: { dist, play, trace } } of results) {
      const { d, y, knots } = play.path;
      const end = play.airSec + play.rollSec;
      assert.equal(d.length, y.length);
      assert.ok((d.length - 1) * 0.05 < end + 1e-9 && d.length * 0.05 >= end - 1e-9, `${d.length} 點，全長 ${end} 秒`);
      assert.ok([...d, ...y, ...knots.flat()].every((value) => Number.isInteger(value) && value >= 0));
      const [ms, endD, endY] = knots.at(-1);
      near(ms / 1000, end, 0.001);
      near(endD / 100, dist, 0.005);
      near(endY / 100, trace.at(-1).y, 0.005);
    }
  });

  it('整則訊息不超過 2 KB', () => {
    const longest = Math.max(...results.map(({ result: { outcome, play } }) => Buffer.byteLength(JSON.stringify({
      type: 'hit:result', outcome, label: 'GROUND OUT', swung: true,
      swing: { directionX: -1.2345678901234567, directionY: -1.2345678901234567 }, play,
    }))));
    assert.ok(longest <= 2048, `最長 ${longest}`);
  });

  it('同樣的輸入得到同樣的結果', () => {
    for (const { input, result } of results) assert.deepEqual(swing(input), result);
  });

  it('用戶端的球場與守備員常數相同', async () => {
    const client = await importClient('battedBall.js');
    assert.deepEqual(client.FIELD, FIELD);
    assert.deepEqual(client.FIELDERS, FIELDERS);
  });

  it('用戶端照 path 畫：終點就是伺服器的落點，途中差不到 5 公分（彈跳點附近 15 公分）', async () => {
    const client = await importClient('battedBall.js');
    for (const { input, result: { dist, play, trace } } of results) {
      const message = JSON.stringify(input);
      const rad = (play.direction * Math.PI) / 180;
      const [x, y, z] = client.getBattedPosition(play, 1000);
      near(x, Math.sin(rad) * dist, 0.006, message);
      near(z, -Math.cos(rad) * dist, 0.006, message);
      near(y, trace.at(-1).y, 0.006, message);

      const bounces = trace.filter((point) => point.landed).map((point) => point.t);
      for (const point of trace) {
        const [px, py, pz] = client.getBattedPosition(play, point.t);
        const error = Math.hypot(Math.hypot(px, pz) - point.d, py - point.y);
        const limit = bounces.some((t) => Math.abs(t - point.t) < 0.06) ? 0.15 : 0.05;
        assert.ok(error <= limit, `${message} t=${point.t.toFixed(3)} 差 ${error.toFixed(3)}`);
      }
    }
  });
});
