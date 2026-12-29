// client/test/battedBall.test.js
// 打出去的球的位置：起點、落點、連續性，以及擊球高度與伺服器一致。
// 結果直接用伺服器的擊球模型算，常數比對在 server/test/battedBall.test.js。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { FIELD, getBattedPosition, getFieldPoint } from '../src/scene/battedBall.js';
import { getArrivalPoint } from '../src/scene/strikeZone.js';

const { getContactHeight, getLaunch, resolveBattedBall } = createRequire(import.meta.url)('../../server/battedBall.js');

function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} 實際 ${actual}，預期 ${expected}`);
}

const plays = [];
for (const timingError of [-0.4, -0.2, -0.1, 0, 0.1, 0.2, 0.4]) {
  for (let missY = -0.9; missY <= 0.9; missY += 0.15) {
    for (const power of [0, 0.5, 1]) {
      plays.push(resolveBattedBall(getLaunch({ timingError, missX: 0, missY, power }), 0.85));
    }
  }
}

describe('getFieldPoint', () => {
  it('中外野在 -z，角度為負在 -x（左外野）', () => {
    const [cx, cz] = getFieldPoint(0, 75);
    near(cx, 0, 1e-9);
    near(cz, -75, 1e-9);
    const [lx, lz] = getFieldPoint(-45, 75);
    assert.ok(lx < 0 && lz < 0);
    near(lx, lz, 1e-9);
  });
});

describe('getBattedPosition', () => {
  it('從擊球高度出發，時間為負時停在起點', () => {
    for (const { play } of plays) {
      for (const t of [0, -1]) {
        const [x, y, z] = getBattedPosition(play, t);
        near(x, 0, 1e-9);
        near(y, 0.85, 1e-9);
        near(z, 0, 1e-9);
      }
    }
  });

  it('停在伺服器算出的地方，之後不再移動', () => {
    for (const { play, dist } of plays) {
      const end = getBattedPosition(play, 1000);
      near(Math.hypot(end[0], end[2]), dist, 0.006);
      getBattedPosition(play, 100).forEach((value, axis) => near(value, end[axis], 1e-9));
    }
  });

  it('全程連續、不低於地面、不倒退', () => {
    for (const { play } of plays) {
      const total = play.airSec + play.rollSec;
      let previous = getBattedPosition(play, 0);
      for (let i = 1; i <= 200; i += 1) {
        const point = getBattedPosition(play, (total * i) / 200);
        const step = Math.hypot(...point.map((value, axis) => value - previous[axis]));
        assert.ok(step <= (play.speed + 40) * (total / 200) + 0.02, `跳動 ${step}`);
        assert.ok(point[1] >= 0);
        assert.ok(Math.hypot(point[0], point[2]) >= Math.hypot(previous[0], previous[2]) - 0.011);
        previous = point;
      }
    }
  });

  it('全壘打在結果確定的時刻高過牆', () => {
    const homeRuns = plays.filter(({ outcome }) => outcome === 'home_run');
    assert.ok(homeRuns.length > 0);
    for (const { play } of homeRuns) {
      const [x, y, z] = getBattedPosition(play, play.sec);
      near(Math.hypot(x, z), FIELD.fence, 0.05);
      assert.ok(y > FIELD.fenceHeight);
    }
  });
});

describe('舊伺服器沒有 path', () => {
  // 部署時新網頁可能先遇到舊伺服器：照當時的公式畫
  const play = {
    direction: 10, angle: 20, speed: 42, height: 0.85, airSec: 1.2, rollSpeed: 12, rollSec: 1.2, sec: 1.2, by: null,
  };

  it('起點、途中與終點照拋物線加滾動', () => {
    near(getBattedPosition(play, 0)[1], 0.85, 1e-9);
    const rad = (20 * Math.PI) / 180;
    const [x, y, z] = getBattedPosition(play, 0.6);
    near(y, 0.85 + 42 * Math.sin(rad) * 0.6 - (25 * 0.36) / 2, 1e-9);
    near(Math.hypot(x, z), 42 * Math.cos(rad) * 0.6, 1e-9);
    const end = getBattedPosition(play, 100);
    near(Math.hypot(end[0], end[2]), 42 * Math.cos(rad) * 1.2 + 12 * 1.2 - 5 * 1.44, 1e-9);
    near(end[1], 0.85 + 42 * Math.sin(rad) * 1.2 - (25 * 1.44) / 2, 1e-9);
  });
});

describe('擊球高度', () => {
  it('伺服器由 targetY 換算的高度等於用戶端球抵達的高度', () => {
    for (let targetY = -1.6; targetY <= 1.6; targetY += 0.2) {
      near(getContactHeight(targetY), getArrivalPoint(0, targetY)[1], 1e-9);
    }
  });
});
