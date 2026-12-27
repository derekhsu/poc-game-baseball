// client/test/fieldView.test.js
// 球場鏡頭放得下整個球場、大字與記分板不擋落點，以及守備員不干擾投打兩個鏡頭。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { FIELD, FIELDERS, getBattedPosition, getFieldPoint } from '../src/scene/battedBall.js';
import { BATTER_VIEW } from '../src/scene/batterView.js';
import { FIELDER_HEIGHT, FIELD_BALL_RADIUS, getBannerTop, worldToScreen } from '../src/scene/fieldView.js';
import { PITCHES, getFlightTime, getFlyingPosition } from '../src/scene/pitchPath.js';
import { worldToScreen as pitcherToScreen } from '../src/scene/pitcherView.js';
import { getHoldTimes } from '../src/resultHold.js';
import { SWING_CONTACT_SEC } from '../src/scene/pitchTiming.js';

const { getContactHeight, getLaunch, resolveBattedBall } = createRequire(import.meta.url)('../../server/battedBall.js');

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1024, height: 600 },
];
const SCOREBOARD_BOTTOM = 72;

const results = [];
for (let timingError = -0.5; timingError <= 0.5; timingError += 0.025) {
  for (let missY = -1; missY <= 1; missY += 0.05) {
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

    it('全壘打的落點看得到，也不被記分板擋住', () => {
      const homeRuns = results.filter((r) => r.outcome === 'home_run');
      assert.ok(homeRuns.length > 100);
      for (const { play } of homeRuns) {
        const p = worldToScreen(getBattedPosition(play, play.airSec), size);
        assert.ok(onScreen(p, size) && p.y > SCOREBOARD_BOTTOM, `${p.x}, ${p.y}`);
      }
    });

    it('大字出現的 1 秒內不蓋住球（界外以外的結果都檢查整段）', () => {
      const seen = new Set();
      for (const { outcome, play } of results) {
        const result = { outcome, play };
        const { revealMs, holdMs } = getHoldTimes(result);
        const top = getBannerTop(result) * size.height;
        const bottom = top + (outcome === 'home_run' ? 72 : 52) * 1.25;
        seen.add(getBannerTop(result));
        const halfWidth = outcome === 'foul' ? 160 : Infinity; // 界外只有短短的「界外 FOUL」，球在兩側
        for (let ms = revealMs; ms <= holdMs; ms += 100) {
          // 打者畫面的球可能已經揮過，收到結果就飛；投手畫面要等棒頭掃過本壘
          for (const contactSec of [0, SWING_CONTACT_SEC]) {
            const [x, y, z] = getBattedPosition(play, ms / 1000 - contactSec);
            const p = worldToScreen([x, y, z], size);
            const radius = p.y - worldToScreen([x, y + FIELD_BALL_RADIUS, z], size).y;
            const covered = p.y + radius > top && p.y - radius < bottom && Math.abs(p.x - size.width / 2) < halfWidth;
            assert.ok(!covered, `${outcome} by ${play.by} 球 ${p.x}, ${p.y}，大字 ${top}–${bottom}`);
          }
        }
      }
      assert.equal(seen.size, 2); // 兩種位置都有用到
    });

    it('大字不蓋住接到球的守備圈', () => {
      for (const fielder of FIELDERS) {
        const result = { outcome: 'fly_out', play: { by: fielder.id } };
        const top = getBannerTop(result) * size.height;
        const near = getFieldPoint(fielder.angle, fielder.dist);
        const farY = worldToScreen([near[0], 0, near[1] - fielder.r], size).y;
        const nearY = worldToScreen([near[0], 0, near[1] + fielder.r], size).y;
        assert.ok(nearY < top || farY > top + 65, `${fielder.id} ${farY}–${nearY}，大字 ${top}`);
      }
    });
  });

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
