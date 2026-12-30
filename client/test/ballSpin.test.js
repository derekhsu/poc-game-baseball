// client/test/ballSpin.test.js
// 球的轉動：轉軸符合變化方向與滾動方向、每格轉幅有上限、停下就不轉，只由球路與時間決定。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { MAX_STEP_RAD, PITCH_SPINS, applySpin, getBattedSpin, getPitchSpin } from '../src/scene/ballSpin.js';
import { getBattedPosition } from '../src/scene/battedBall.js';
import { FIELD_BALL_RADIUS } from '../src/scene/fieldView.js';
import { PITCHES, getFlightTime } from '../src/scene/pitchPath.js';

const { getContactHeight, getLaunch, resolveBattedBall } = createRequire(import.meta.url)('../../server/battedBall.js');

const FRAME = 1 / 60;
const orient = (spin) => applySpin(new THREE.Quaternion(), spin);
const turned = (a, b) => orient(a).angleTo(orient(b));
// 球面最上方那一點的移動方向（轉軸 × 上），轉角為負時相反
const topMoves = ({ axis, angle }) =>
  new THREE.Vector3(...axis).multiplyScalar(Math.sign(angle)).cross(new THREE.Vector3(0, 1, 0));
// 投球的馬格努斯力方向：ω × v，球往 +z 飛
const force = (type) => new THREE.Vector3(...PITCH_SPINS[type].axis).cross(new THREE.Vector3(0, 0, 1)).normalize();

const plays = [];
for (const timingError of [-0.4, -0.2, 0, 0.2, 0.4]) {
  for (const missY of [-0.9, -0.5, 0, 0.5, 0.9]) {
    for (const power of [0, 0.5, 1]) {
      plays.push(resolveBattedBall(getLaunch({ timingError, missX: 0, missY, power }), getContactHeight(0)).play);
    }
  }
}
// 正中方向、蓄一半與蓄滿的各種高低，涵蓋落地前撞牆的球
const wallPlays = [];
for (let missY = -0.3; missY <= 0.9; missY += 0.05) {
  for (const power of [0.5, 1]) wallPlays.push(resolveBattedBall(getLaunch({ timingError: 0, missX: 0, missY, power }), 0.85).play);
}
const endOf = (play) => play.airSec + play.rollSec;
const legacy = { direction: 20, angle: 12, speed: 40, height: 0.85, airSec: 0.8, rollSpeed: 15, rollSec: 1.5, sec: 1, by: null };

describe('投球的轉動', () => {
  it('八種球都有設定，沒有多也沒有少', () => {
    assert.deepEqual(Object.keys(PITCH_SPINS), Object.keys(PITCHES));
  });

  it('轉軸符合變化方向', () => {
    assert.ok(force('fastball').y > 0.9, '直球後旋');
    assert.ok(force('curveball').y < -0.8, '曲球上旋');
    for (const [type, { breakX }] of Object.entries(PITCHES)) {
      if (breakX !== 0 && type !== 'knuckleball') assert.equal(Math.sign(force(type).x), Math.sign(breakX), type);
    }
    for (const type of ['sinker', 'changeup']) assert.ok(force(type).y < force('fastball').y, type);
    for (const type of ['slider', 'cutter']) assert.ok(Math.abs(PITCH_SPINS[type].axis[2]) > 0.3, `${type} 帶螺旋`);
  });

  it('快慢的相對關係保留：指叉慢、蝴蝶球整段約半圈', () => {
    const pitch = (pitchType) => ({ pitchType, targetX: 0, targetY: 0, speed: 1 });
    const angleAt = (type, t) => Math.abs(getPitchSpin(pitch(type), t).angle);
    assert.ok(angleAt('forkball', 0.5) < angleAt('changeup', 0.5));
    assert.ok(angleAt('changeup', 0.5) < angleAt('fastball', 0.5));
    const total = angleAt('knuckleball', getFlightTime(pitch('knuckleball')));
    assert.ok(Math.abs(total - Math.PI) < 0.3, `${total}`);
  });

  it('每格不超過上限（約 30 度），離手前不轉，同一時間同一角度', () => {
    assert.ok(MAX_STEP_RAD <= Math.PI / 6 + 1e-9);
    for (const pitchType of Object.keys(PITCHES)) {
      const pitch = { pitchType, targetX: 0.4, targetY: -0.3, speed: 0.7 };
      assert.equal(getPitchSpin(pitch, -0.5).angle, 0);
      for (let t = 0; t < 1.6; t += FRAME) {
        assert.ok(turned(getPitchSpin(pitch, t), getPitchSpin(pitch, t + FRAME)) <= MAX_STEP_RAD + 1e-6, pitchType);
      }
      assert.deepEqual(getPitchSpin(pitch, 0.3), getPitchSpin(pitch, 0.3));
    }
  });

  it('不認得的球種當直球，不丟例外', () => {
    assert.deepEqual(getPitchSpin({ pitchType: 'toString', speed: 1 }, 0.3).axis, PITCH_SPINS.fastball.axis);
  });
});

describe('打出去的球的轉動', () => {
  const base = { direction: 0, angle: 30, speed: 40, height: 0.85, airSec: 2, rollSpeed: 0, rollSec: 0, sec: 2, by: null };

  it('落地前後旋：球面上方往後；上旋相反；後旋越多轉越快', () => {
    for (const direction of [-30, 0, 30]) {
      const rad = (direction * Math.PI) / 180;
      const forward = new THREE.Vector3(Math.sin(rad), 0, -Math.cos(rad));
      assert.ok(topMoves(getBattedSpin({ ...base, direction, spin: 2000 }, 0.5)).dot(forward) < -0.99);
      assert.ok(topMoves(getBattedSpin({ ...base, direction, spin: -2000 }, 0.5)).dot(forward) > 0.99);
    }
    assert.ok(Math.abs(getBattedSpin({ ...base, spin: 900 }, 0.5).angle) < Math.abs(getBattedSpin({ ...base, spin: 2500 }, 0.5).angle));
  });

  it('伺服器的 play 帶著後旋轉速', () => {
    assert.ok(plays.every((play) => Number.isFinite(play.spin)));
  });

  it('沒有 spin 的舊伺服器當一般後旋', () => {
    assert.deepEqual(getBattedSpin(base, 0.5), getBattedSpin({ ...base, spin: 1800 }, 0.5));
    assert.ok(Number.isFinite(getBattedSpin(legacy, 1.2).angle));
  });

  it('落地後往前滾：球面上方往前，角度跟著移動距離走', () => {
    for (const play of [...plays, legacy]) {
      if (play.rollSec < 0.3) continue;
      const rad = (play.direction * Math.PI) / 180;
      const spin = getBattedSpin(play, play.airSec + 0.2);
      if (spin.angle === 0) continue;
      assert.ok(topMoves(spin).dot(new THREE.Vector3(Math.sin(rad), 0, -Math.cos(rad))) > 0.99);
    }
    // 慢速滾動時，轉角就是滾過的距離除以球場鏡頭上的球半徑
    const slow = { ...legacy, speed: 8, angle: 0, height: 0, airSec: 0, rollSpeed: 6, rollSec: 0.6 };
    const [x, , z] = getBattedPosition(slow, 0.6);
    assert.ok(Math.abs(getBattedSpin(slow, 0.6).angle - Math.hypot(x, z) / FIELD_BALL_RADIUS) < 0.05);
  });

  it('每格不超過上限，落地瞬間角度不跳動', () => {
    for (const play of [...plays, legacy]) {
      for (let t = -0.1; t < endOf(play) + 0.2; t += FRAME) {
        const step = turned(getBattedSpin(play, t), getBattedSpin(play, t + FRAME));
        assert.ok(step <= MAX_STEP_RAD + 1e-6, `t=${t.toFixed(2)} 轉 ${step}`);
      }
    }
  });

  it('球停就停、撞牆就停', () => {
    for (const play of [...plays, legacy]) {
      assert.ok(turned(getBattedSpin(play, endOf(play)), getBattedSpin(play, endOf(play) + 1)) < 1e-6);
    }
    // 撞牆：距離不再增加之後就不轉
    let walls = 0;
    let inAir = 0; // 還沒落地就撞牆、沿牆落下的球
    for (const play of [...plays, ...wallPlays]) {
      const reach = (t) => Math.hypot(...[0, 2].map((axis) => getBattedPosition(play, t)[axis]));
      if (Math.abs(reach(1000) - 74.5) > 0.02) continue;
      let hit = 0;
      while (reach(hit) < 74.49) hit += 0.01;
      if (hit <= play.airSec) inAir += 1;
      walls += 1;
      assert.ok(turned(getBattedSpin(play, hit + 0.05), getBattedSpin(play, hit + 0.6)) < 0.05, `${hit} ${play.airSec}`);
    }
    assert.ok(walls > 0 && inAir > 0, `${walls} ${inAir}`);
  });
});

describe('停住的球', () => {
  it('投來的球停住後不再轉，減速時角速度連續下降', () => {
    for (const pitchType of Object.keys(PITCHES)) {
      const pitched = { pitchType, targetX: 0, targetY: 0, speed: 1 };
      const flight = getFlightTime(pitched);
      const at = (t) => getPitchSpin(pitched, t).angle;
      assert.ok(Math.abs(at(flight + 60) - at(flight + 90)) < 1e-9, `${pitchType} 停住後不轉`);
      const h = 1e-4;
      const before = (at(flight) - at(flight - h)) / h;
      const after = (at(flight + h) - at(flight)) / h;
      assert.ok(Math.abs(before - after) < before * 0.01, `${pitchType} 過本壘時轉速連續`);
      assert.ok((at(flight + 0.05 + h) - at(flight + 0.05)) / h < before / 2, `${pitchType} 轉速跟著減慢`);
    }
  });
});
