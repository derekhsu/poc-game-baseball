// client/test/fieldView.test.js
// 球場鏡頭放得下整個球場、大字與記分板不擋落點，以及守備員不干擾投打兩個鏡頭。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { FIELD, FIELDERS, getBattedPosition, getFieldPoint } from '../src/scene/battedBall.js';
import { BATTER_VIEW } from '../src/scene/batterView.js';
import { FIELD_VIEW, FIELDER_HEIGHT, FIELD_BALL_RADIUS, getBannerTop, getFieldView, getShadowRadius, worldToScreen } from '../src/scene/fieldView.js';
import { PITCHES, getFlightTime, getFlyingPosition } from '../src/scene/pitchPath.js';
import { worldToScreen as pitcherToScreen } from '../src/scene/pitcherView.js';
import { getHoldTimes } from '../src/resultHold.js';
import { FIELD_VIEW_SEC, SWING_CONTACT_SEC } from '../src/scene/pitchTiming.js';

const { getContactHeight, getLaunch, resolveBattedBall } = createRequire(import.meta.url)('../../server/battedBall.js');

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1024, height: 600 },
  { width: 2560, height: 1080 },
];
const SCOREBOARD_BOTTOM = 72;

const results = [];
for (let timingError = -0.5; timingError <= 0.5; timingError += 0.05) {
  for (let missY = -1; missY <= 1; missY += 0.1) {
    for (const missX of [0, 0.7]) {
      for (const power of [0, 0.5, 1]) {
        for (const targetY of [-1.6, 0, 1.6]) {
          results.push(resolveBattedBall(getLaunch({ timingError, missX, missY, power }), getContactHeight(targetY)));
        }
      }
    }
  }
}

const onScreen = ({ x, y }, { width, height }) => x >= 0 && x <= width && y >= 0 && y <= height;

for (const size of SIZES) {
  const name = `${size.width}×${size.height}`;

  describe(`球場鏡頭 ${name}`, () => {
    it('放得下本壘、兩側標竿與整面牆，牆不被記分板擋住', () => {
      const points = [[0, 0, 0]];
      for (let angle = -FIELD.foulAngle; angle <= FIELD.foulAngle; angle += 5) {
        const [x, z] = getFieldPoint(angle, FIELD.fence);
        points.push([x, 0, z], [x, FIELD.fenceHeight, z]);
      }
      for (const point of points) {
        const p = worldToScreen(point, size);
        assert.ok(onScreen(p, size), `${point} → ${p.x}, ${p.y}`);
        assert.ok(p.y > SCOREBOARD_BOTTOM);
      }
    });

    it('球與影子全程在畫面裡，不被記分板蓋住', () => {
      for (const { outcome, play } of results) {
        const { holdMs } = getHoldTimes({ outcome, play });
        for (const contactSec of [0, SWING_CONTACT_SEC]) {
          for (let sec = FIELD_VIEW_SEC; sec <= holdMs / 1000; sec += 0.1) {
            const t = sec - contactSec;
            const view = getFieldView(play, t);
            const [x, y, z] = getBattedPosition(play, t);
            const p = worldToScreen([x, y, z], size, view);
            const radius = p.y - worldToScreen([x, y + FIELD_BALL_RADIUS, z], size, view).y;
            const message = `${outcome} ${play.direction.toFixed(0)}° 仰角 ${play.angle.toFixed(0)} t=${t.toFixed(2)} → ${p.x.toFixed(0)}, ${p.y.toFixed(0)}`;
            assert.ok(onScreen(p, size) && p.y - radius > SCOREBOARD_BOTTOM, message);
            assert.ok(onScreen(worldToScreen([x, 0, z], size, view), size), `影子 ${message}`);
          }
        }
      }
    });

    it('大字出現的 1 秒內不蓋住球', () => {
      for (const { outcome, play } of results) {
        const result = { outcome, play };
        const { revealMs, holdMs } = getHoldTimes(result);
        const top = getBannerTop(result) * size.height;
        const bottom = top + (outcome === 'home_run' ? 72 : 52) * 1.25;
        assert.ok(top > SCOREBOARD_BOTTOM);
        const halfWidth = outcome === 'foul' ? 160 : Infinity; // 界外只有短短的「界外 FOUL」，球在兩側
        for (let ms = revealMs; ms <= holdMs; ms += 100) {
          for (const contactSec of [0, SWING_CONTACT_SEC]) {
            const t = ms / 1000 - contactSec;
            const view = getFieldView(play, t);
            const [x, y, z] = getBattedPosition(play, t);
            const p = worldToScreen([x, y, z], size, view);
            const radius = p.y - worldToScreen([x, y + FIELD_BALL_RADIUS, z], size, view).y;
            const covered = p.y + radius > top && p.y - radius < bottom && Math.abs(p.x - size.width / 2) < halfWidth;
            assert.ok(!covered, `${outcome} by ${play.by} 球 ${p.x.toFixed(0)}, ${p.y.toFixed(0)}，大字 ${top}–${bottom}`);
          }
        }
      }
    });

    it('大字不蓋住接到球的守備圈', () => {
      let checked = 0;
      for (const { outcome, play } of results) {
        const fielder = FIELDERS.find(({ id }) => id === play.by);
        if (!fielder) continue;
        checked += 1;
        const view = getFieldView(play, play.sec);
        const top = getBannerTop({ outcome, play }) * size.height;
        const [x, z] = getFieldPoint(fielder.angle, fielder.dist);
        const farY = worldToScreen([x, 0, z - fielder.r], size, view).y;
        const nearY = worldToScreen([x, 0, z + fielder.r], size, view).y;
        assert.ok(nearY < top || farY > top + 65, `${fielder.id} ${farY}–${nearY}，大字 ${top}`);
      }
      assert.ok(checked > 100);
    });
  });

  if (size.width / size.height > 2) continue; // 超寬視窗只檢查球場鏡頭；投打鏡頭沒有改
  describe(`投球時的守備員 ${name}`, () => {
    it('投手畫面看不到任何守備員', () => {
      for (const { id, angle, dist } of FIELDERS) {
        const [x, z] = getFieldPoint(angle, dist);
        for (const dx of [-0.5, 0.5]) {
          const p = pitcherToScreen([x + dx, FIELDER_HEIGHT / 2, z], size);
          assert.ok(p.x < 0 || p.x > size.width, `${id} 在 x = ${p.x}`);
        }
      }
    });

    it('打者畫面上，守備員不碰到任何一條球路', () => {
      const camera = new THREE.PerspectiveCamera(BATTER_VIEW.fov, size.width / size.height);
      camera.position.set(...BATTER_VIEW.position);
      camera.lookAt(...BATTER_VIEW.lookAt);
      camera.updateMatrixWorld();
      const toX = (point) => ((new THREE.Vector3(...point).project(camera).x + 1) / 2) * size.width;

      let left = Infinity;
      let right = -Infinity;
      for (const pitchType of Object.keys(PITCHES)) {
        for (const targetX of [-1.6, 0, 1.6]) {
          for (const targetY of [-1.6, 1.6]) {
            const pitch = { pitchType, targetX, targetY, speed: 0.5 };
            const flight = getFlightTime(pitch);
            for (let i = 0; i <= 40; i += 1) {
              const position = getFlyingPosition(pitch, (flight * i) / 40);
              if (!position) continue;
              left = Math.min(left, toX(position));
              right = Math.max(right, toX(position));
            }
          }
        }
      }
      assert.ok(left < right);
      for (const { id, angle, dist } of FIELDERS) {
        const [x, z] = getFieldPoint(angle, dist);
        const isClear = toX([x + 0.5, 0, z]) < left - 10 || toX([x - 0.5, 0, z]) > right + 10;
        assert.ok(isClear, `${id} 在 ${toX([x, 0, z])}，球路 ${left}–${right}`);
      }
    });
  });
}

describe('跟著球的鏡頭', () => {
  const STEP = 1 / 60;
  // 每一格鏡頭看的方向（左右與上下的角度，度）
  const angles = (play, t) => {
    const { position, lookAt } = getFieldView(play, t);
    const [dx, dy, dz] = lookAt.map((value, i) => value - position[i]);
    return [Math.atan2(dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))].map((rad) => (rad * 180) / Math.PI);
  };
  const track = (play) => {
    const frames = [];
    for (let t = 0; t <= play.airSec + play.rollSec + 1; t += STEP) frames.push(angles(play, t));
    return frames;
  };
  const range = (frames, axis) => Math.max(...frames.map((f) => f[axis])) - Math.min(...frames.map((f) => f[axis]));
  const apexOf = (play) => Math.max(...play.path.y) / 100;
  const sample = results.filter((_, i) => i % 7 === 0);

  it('位置固定、只轉動；同一路徑與時間得到同一個畫面', () => {
    const { play } = results[100];
    assert.deepEqual(getFieldView(play, 0.7), getFieldView(play, 0.7));
    assert.deepEqual(getFieldView(play, 0.7).position, FIELD_VIEW.position);
  });

  it('轉動平順：每秒不超過 50 度，也沒有突然的加速', () => {
    for (const { play } of sample) {
      const frames = track(play);
      for (let i = 2; i < frames.length; i += 1) {
        for (const axis of [0, 1]) {
          const speed = frames[i][axis] - frames[i - 1][axis];
          assert.ok(Math.abs(speed) <= 50 * STEP, `轉速 ${speed / STEP}`);
          assert.ok(Math.abs(speed - (frames[i - 1][axis] - frames[i - 2][axis])) <= 0.12, '突然加速');
        }
      }
    }
  });

  it('打進場內的滾地球不晃', () => {
    const grounders = sample.filter(({ outcome, play }) => outcome !== 'foul' && apexOf(play) < 2);
    assert.ok(grounders.length > 10);
    for (const { play } of grounders) {
      const frames = track(play);
      assert.ok(range(frames, 0) < 1.5 && range(frames, 1) < 1, `${range(frames, 0)} ${range(frames, 1)}`);
    }
  });

  it('高飛球看得出抬高：鏡頭跟著往上再放下', () => {
    const high = sample.filter(({ outcome, play }) => outcome !== 'foul' && apexOf(play) > 20);
    assert.ok(high.length > 10);
    for (const { play } of high) assert.ok(range(track(play), 1) > 3, `${range(track(play), 1)}`);
  });

  it('舊伺服器沒有 path 也算得出鏡頭', () => {
    const play = { direction: 0, angle: 30, speed: 40, height: 0.85, airSec: 1.6, rollSpeed: 0, rollSec: 0, sec: 1.6, by: null };
    assert.ok(getFieldView(play, 0.8).lookAt.every(Number.isFinite));
  });
});

describe('影子', () => {
  it('遠處的影子放大，50 公尺外仍有幾個像素高；近處維持原本大小', () => {
    assert.equal(getShadowRadius([0, 0]), 0.6);
    for (const dist of [50, 65, 80]) {
      const radius = getShadowRadius([0, -dist]);
      assert.ok(radius > 1.3);
      const size = { width: 1024, height: 600 };
      const height = worldToScreen([0, 0, -dist + radius], size).y - worldToScreen([0, 0, -dist - radius], size).y;
      assert.ok(height >= 3, `${dist} 公尺：${height} px`);
    }
  });
});
