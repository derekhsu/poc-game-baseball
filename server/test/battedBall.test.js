// server/test/battedBall.test.js
// 擊球模型與守備判定（擊球規格第 2、3 節）。距離為公尺、角度為度、時間為秒。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { FIELD, FIELDERS, BAT, getContactHeight, getLaunch, resolveBattedBall } = require('../battedBall');

const PLAY_KEYS = ['airSec', 'angle', 'by', 'direction', 'height', 'rollSec', 'rollSpeed', 'sec', 'speed'];

// 以離棒狀態打一球；未指定時為正中方向、擊球高度 0.85 公尺
function bat({ direction = 0, angle = 20, speed = 42, height = 0.85 } = {}) {
  return resolveBattedBall({ direction, angle, speed }, height);
}

// 以揮棒誤差打一球；未指定時三項都完美、未蓄力
function swing({ timingError = 0, missX = 0, missY = 0, power = 0, height = 0.85 } = {}) {
  return resolveBattedBall(getLaunch({ timingError, missX, missY, power }), height);
}

// 以指定仰角剛好落在 dist 公尺處的初速
function speedFor(dist, angle, height = 0.85) {
  const rad = (angle * Math.PI) / 180;
  return Math.sqrt((BAT.gravity * dist ** 2) / (2 * Math.cos(rad) ** 2 * (height + dist * Math.tan(rad))));
}

function near(actual, expected, tolerance, message = '') {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message} 實際 ${actual}，預期 ${expected}`);
}

function importClient(file) {
  return import(pathToFileURL(path.join(__dirname, '../../client/src/scene', file)));
}

describe('getLaunch', () => {
  it('三項都完美：正中方向、仰角 20 度，初速依蓄力由 42 到 59', () => {
    for (const [power, speed] of [[0, 42], [0.5, 50.5], [1, 59]]) {
      assert.deepEqual(getLaunch({ timingError: 0, missX: 0, missY: 0, power }), { direction: 0, angle: 20, speed });
    }
  });

  it('揮早往左外野（負）、揮晚往右外野（正），75 毫秒為 45 度', () => {
    near(getLaunch({ timingError: -0.3, missX: 0, missY: 0, power: 0 }).direction, -45, 1e-9);
    near(getLaunch({ timingError: -0.1, missX: 0, missY: 0, power: 0 }).direction, -15, 1e-9);
    near(getLaunch({ timingError: 0.1, missX: 0, missY: 0, power: 0 }).direction, 15, 1e-9);
  });

  it('missY 為正（球在框的上半部）仰角變大，範圍 -14 到 54 度', () => {
    assert.equal(getLaunch({ timingError: 0, missX: 0, missY: 1, power: 0 }).angle, 54);
    assert.equal(getLaunch({ timingError: 0, missX: 0, missY: -1, power: 0 }).angle, -14);
  });

  it('左右誤差只降低初速，不影響方向；正負對稱', () => {
    for (const missX of [0.8, -0.8]) {
      const launch = getLaunch({ timingError: 0, missX, missY: 0, power: 0 });
      assert.equal(launch.direction, 0);
      assert.equal(launch.angle, 20);
      near(launch.speed, 42 * (1 - 0.2 * 0.64), 1e-9);
    }
  });

  it('高低與時機誤差也降低初速；超出界外線後時機的損失不再增加', () => {
    near(getLaunch({ timingError: 0, missX: 0, missY: 0.5, power: 0 }).speed, 42 * 0.925, 1e-9);
    near(getLaunch({ timingError: 0.15, missX: 0, missY: 0, power: 0 }).speed, 42 * 0.95, 1e-9);
    near(getLaunch({ timingError: 0.49, missX: 0, missY: 0, power: 0 }).speed, 42 * 0.8, 1e-9);
  });
});

describe('resolveBattedBall 的判定順序', () => {
  it('方向角達到 45 度為界外，44.9 度不是；兩側相同', () => {
    for (const side of [-1, 1]) {
      assert.equal(bat({ direction: side * 45 }).outcome, 'foul');
      assert.equal(bat({ direction: side * 44.9 }).outcome, 'hit');
    }
  });

  it('界外優先於其他規則：落在界外的高飛球與飛過牆的球都不是出局或全壘打', () => {
    for (const fields of [{ angle: 50, speed: 24 }, { angle: 35, speed: 59 }]) {
      const { outcome, play } = bat({ direction: 60, ...fields });
      assert.equal(outcome, 'foul');
      assert.equal(play.by, null);
    }
  });

  it('低平球經過內野手面前、高度在 2.2 公尺以下為接殺，高過就飛過去', () => {
    const low = bat({ direction: -13, angle: 10, speed: 40 });
    assert.deepEqual([low.outcome, low.play.by], ['fly_out', 'SS']);
    assert.ok(low.dist < 29, '在落地前接到');

    // 同樣經過圈心，剛好高過與低於 2.2 公尺
    const heightAt = (angle) => {
      const rad = (angle * Math.PI) / 180;
      const t = 29 / (40 * Math.cos(rad));
      return 0.85 + 40 * Math.sin(rad) * t - (BAT.gravity * t * t) / 2;
    };
    let below = 10;
    let above = 30;
    for (let i = 0; i < 60; i += 1) {
      const mid = (below + above) / 2;
      if (heightAt(mid) < 2.2) below = mid;
      else above = mid;
    }
    assert.equal(bat({ direction: -13, angle: below - 0.01, speed: 40 }).outcome, 'fly_out');
    assert.notEqual(bat({ direction: -13, angle: above + 0.01, speed: 40 }).play.by, 'SS');
  });

  it('到牆邊時高於 2.5 公尺為全壘打，低於則是停在牆腳前 0.5 公尺的安打', () => {
    // 仰角 20 度、到 75 公尺處剛好高 2.5 公尺的初速
    const edge = speedFor(75, 20, 0.85 - 2.5);

    const over = bat({ speed: edge + 0.01 });
    assert.equal(over.outcome, 'home_run');
    assert.ok(over.dist > 75);
    assert.ok(over.play.sec < over.play.airSec, '過牆的瞬間結果就確定，球繼續飛');
    near(over.play.sec, 75 / ((edge + 0.01) * Math.cos(Math.PI / 9)), 1e-9);

    const wall = bat({ speed: edge - 0.01 });
    assert.equal(wall.outcome, 'hit');
    near(wall.dist, 74.5, 1e-9);
    assert.equal(wall.play.rollSec, 0);
    assert.ok(wall.play.speed < edge - 0.01, '改送剛好落在牆腳的初速');
    near(wall.play.speed, speedFor(74.5, 20), 1e-9);
  });

  it('落在外野手的圈內為接殺，圈外為安打', () => {
    // 左外野手在 56 公尺、半徑 9.5 公尺：46.5 到 65.5
    for (const [dist, outcome, by] of [
      [46.4, 'hit', null], [46.6, 'fly_out', 'LF'], [65.4, 'fly_out', 'LF'], [65.6, 'hit', null],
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
    const inside = bat({ angle: 45, speed: speedFor(29.9, 45) });
    assert.deepEqual([inside.outcome, inside.play.by], ['fly_out', 'infield']);
    assert.equal(bat({ angle: 45, speed: speedFor(30.1, 45) }).outcome, 'hit');

    assert.equal(bat({ angle: 25.1, speed: speedFor(20, 25.1) }).outcome, 'fly_out');
    assert.equal(bat({ angle: 24.9, speed: speedFor(20, 24.9) }).outcome, 'ground_out');
  });

  it('滾地球：滾進內野手的圈、停在內野都是出局，滾出內野是安打', () => {
    const toFielder = bat({ direction: -13, angle: 0, speed: 40 });
    assert.deepEqual([toFielder.outcome, toFielder.play.by], ['ground_out', 'SS']);
    near(toFielder.dist, 29, 1e-9);

    const stopped = bat({ angle: -7, speed: 40 });
    assert.deepEqual([stopped.outcome, stopped.play.by], ['ground_out', 'infield']);
    assert.ok(stopped.dist < FIELD.infield);

    const through = bat({ angle: -7, speed: 45 });
    assert.deepEqual([through.outcome, through.play.by], ['hit', null]);
    assert.ok(through.dist > FIELD.infield);
    assert.ok(through.play.sec < through.play.airSec + through.play.rollSec, '滾出內野就確定，球繼續滾');
  });

  it('外野安打滾到外野手的圈邊就停下，仍是安打', () => {
    const { outcome, dist, play } = bat({ direction: 22, angle: 20, speed: 40 });
    const edge = 56 - 9.5;
    assert.deepEqual([outcome, play.by], ['hit', null]);
    near(dist, edge, 1e-9);
  });
});

describe('落地與滾動', () => {
  it('規格第 2 節的四個例子', () => {
    for (const [missY, power, landing, end, outcome] of [
      [-0.3, 0, 26.6, 46.9, 'hit'],
      [-0.25, 0, 30.2, 48.5, 'hit'],
      [0.4, 0, 60.2, 67.0, 'hit'],
    ]) {
      const { play, dist, ...result } = swing({ missY, power });
      assert.equal(result.outcome, outcome);
      near(play.speed * Math.cos((play.angle * Math.PI) / 180) * play.airSec, landing, 0.06, `my ${missY} 落地`);
      near(dist, end, 0.06, `my ${missY} 停點`);
    }
    // 「低球」：最低的壞球，擊球高度 0.29 公尺
    const low = swing({ missY: -0.99, power: 1, height: getContactHeight(-1.6) });
    assert.equal(low.outcome, 'ground_out');
    near(low.play.speed * Math.cos((low.play.angle * Math.PI) / 180) * low.play.airSec, 1.2, 0.06);
    near(low.dist, 19.4, 0.06);
  });

  it('仰角低於 -11 度時，不論蓄力都滾不出內野', () => {
    for (let missY = -1; missY <= -31.1 / 34; missY += 0.005) {
      for (let power = 0; power <= 1; power += 0.1) {
        for (const height of [0.29, 0.85, 1.41]) {
          assert.equal(swing({ missY, power, height }).outcome, 'ground_out', `my ${missY} 蓄力 ${power}`);
        }
      }
    }
  });

  it('跨過 30 公尺落地時停點沒有跳動', () => {
    let previous = null;
    for (let missY = -0.5; missY < 0.2; missY += 0.002) {
      const { outcome, dist } = swing({ missY });
      if (outcome === 'hit' && previous !== null) near(dist, previous, 0.3, `my ${missY.toFixed(3)}`);
      previous = outcome === 'hit' ? dist : null;
    }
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

  it('同樣的輸入得到同樣的結果', () => {
    for (const { input, result } of results) assert.deepEqual(swing(input), result);
  });

  it('用戶端的球場與守備員常數相同，畫出的終點就是伺服器的落點', async () => {
    const client = await importClient('battedBall.js');
    assert.deepEqual(client.FIELD, FIELD);
    assert.deepEqual(client.FIELDERS, FIELDERS);

    for (const { input, result: { dist, play } } of results) {
      const [x, y, z] = client.getBattedPosition(play, play.airSec + play.rollSec);
      const rad = (play.direction * Math.PI) / 180;
      const message = JSON.stringify(input);
      near(x, Math.sin(rad) * dist, 1e-6, message);
      near(z, -Math.cos(rad) * dist, 1e-6, message);
      // 低平球在空中被接到，高度不超過手搆得到的 2.2 公尺；其餘都在地上
      assert.ok(y >= 0 && y <= (play.by !== null && play.rollSec === 0 ? BAT.reach : 1e-6), message);

      // 終點的高度會夾在地面，看不出重力不同，另外比對飛行途中
      const half = play.airSec / 2;
      const midHeight = play.height + play.speed * Math.sin((play.angle * Math.PI) / 180) * half - (BAT.gravity * half * half) / 2;
      near(client.getBattedPosition(play, half)[1], midHeight, 1e-9, message);
    }
  });
});
