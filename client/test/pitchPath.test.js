// client/test/pitchPath.test.js
// 球路純函式的測試：必到落點、前進不回頭、不穿地、過本壘的接縫、出手交接與自動判定的時限
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_SWING_GRACE_MS, PASS_THROUGH_M, PITCHES, getArrivalDelay, getFlightTime, getFlyingPosition, getNoSwingDelay,
  getPitchPosition, getSwingTiming,
} from '../src/scene/pitchPath.js';
import { PITCH_WINDUP_SEC, RELEASE_POINT, getSecondsSinceRelease } from '../src/scene/pitchTiming.js';
import { STRIKE_ZONE, getArrivalPoint } from '../src/scene/strikeZone.js';

const PITCH_TYPES = Object.keys(PITCHES);
const TARGET_RANGE = 1.6; // 規格中投手可選落點的最大範圍
const BALL_RADIUS = 0.075;

const distance = (a, b) => Math.hypot(...a.map((value, i) => value - b[i]));

// Halton 序列：不用亂數也能均勻鋪滿範圍，每次執行的案例都相同
function halton(index, base) {
  let fraction = 1;
  let result = 0;
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    fraction /= base;
    result += fraction * (i % base);
  }
  return result;
}

function samplePitches(pitchType) {
  const pitches = [];
  for (let i = 1; i <= 300; i++) {
    pitches.push({
      pitchType,
      targetX: (halton(i, 2) * 2 - 1) * TARGET_RANGE,
      targetY: (halton(i, 3) * 2 - 1) * TARGET_RANGE,
      speed: halton(i, 5),
    });
  }
  for (const targetX of [-TARGET_RANGE, 0, TARGET_RANGE]) {
    for (const targetY of [-TARGET_RANGE, 0, TARGET_RANGE]) {
      for (const speed of [0, 1]) pitches.push({ pitchType, targetX, targetY, speed });
    }
  }
  return pitches;
}

for (const pitchType of PITCH_TYPES) {
  test(`${pitchType}：從出手點出發、抵達落點、前進不回頭、不穿地`, () => {
    for (const pitch of samplePitches(pitchType)) {
      const flight = getFlightTime(pitch);
      const target = getArrivalPoint(pitch.targetX, pitch.targetY);
      assert.ok(distance(getPitchPosition(pitch, 0), RELEASE_POINT) < 1e-9);
      assert.ok(distance(getPitchPosition(pitch, flight), target) < 1e-9);

      let previousZ = -Infinity;
      for (let i = 0; i <= 120; i++) {
        const [x, y, z] = getPitchPosition(pitch, (flight * i) / 100); // 含過本壘後的一段
        assert.ok([x, y, z].every(Number.isFinite));
        assert.ok(z > previousZ, '球不可倒退');
        assert.ok(z < STRIKE_ZONE.z + PASS_THROUGH_M, '停在捕手接球的位置之前');
        previousZ = z;
        assert.ok(y > BALL_RADIUS, '球不可穿過地面');
      }
    }
  });

  test(`${pitchType}：過本壘時位置與速度連續`, () => {
    const h = 1e-4;
    for (const pitch of samplePitches(pitchType)) {
      const flight = getFlightTime(pitch);
      const target = getPitchPosition(pitch, flight);
      const before = getPitchPosition(pitch, flight - h);
      const after = getPitchPosition(pitch, flight + h);
      const velocityBefore = target.map((v, i) => (v - before[i]) / h);
      const velocityAfter = after.map((v, i) => (v - target[i]) / h);
      assert.ok(distance(velocityBefore, velocityAfter) < 0.1);
    }
  });
}

test('飛行時間：力道越大越快，範圍與規格一致', () => {
  const range = (pitchType) => [1, 0].map((speed) => getFlightTime({ pitchType, speed }));
  assert.deepEqual(range('fastball').map((v) => v.toFixed(2)), ['0.65', '0.85']);
  assert.deepEqual(range('slider').map((v) => v.toFixed(2)), ['0.80', '1.00']);
  assert.deepEqual(range('curveball').map((v) => v.toFixed(2)), ['1.05', '1.25']);
});

test('滑球往手套側（+x）彎，與落點在哪一側無關', () => {
  for (const targetX of [-1, 0, 1]) {
    const slider = { pitchType: 'slider', targetX, targetY: 0, speed: 1 };
    const [x, , z] = getPitchPosition(slider, getFlightTime(slider) * 0.7);
    const progress = (z - RELEASE_POINT[2]) / (STRIKE_ZONE.z - RELEASE_POINT[2]);
    const straightX = RELEASE_POINT[0] + (getArrivalPoint(targetX, 0)[0] - RELEASE_POINT[0]) * progress;
    assert.ok(x < straightX - 0.1, '途中應在直線的投球手側，最後才彎回來');
  }
});

test('球種或力道不合法時退回直球與 0.5，不丟例外也不算出 NaN', () => {
  const normal = { pitchType: 'fastball', targetX: 0.5, targetY: -0.5, speed: 0.5 };
  for (const pitchType of [undefined, null, 'unknown', 'constructor', 'toString', '__proto__', 3, {}]) {
    for (const speed of [undefined, null, NaN, '1']) {
      const pitch = { ...normal, pitchType, speed };
      assert.equal(getFlightTime(pitch), getFlightTime(normal));
      assert.deepEqual(getPitchPosition(pitch, 0.3), getPitchPosition(normal, 0.3));
    }
  }
  assert.equal(getFlightTime({ ...normal, speed: 9 }), PITCHES.fastball.fast);
  assert.equal(getFlightTime({ ...normal, speed: -9 }), PITCHES.fastball.slow);
});

test('出手交接：任何時刻，手上的球與飛行的球最多一顆，出手到過本壘剛好一顆', () => {
  const startedAt = 1234.5;
  for (const pitchType of PITCH_TYPES) {
    const pitch = { pitchType, targetX: -1, targetY: 1, speed: 1, startedAt };
    const flight = getFlightTime(pitch);
    for (let ms = 0; ms <= 3000; ms += 0.5) {
      const t = getSecondsSinceRelease(startedAt, startedAt + ms);
      const held = t < 0; // 與 Character.jsx 相同的條件
      const flying = getFlyingPosition(pitch, t) !== null;
      assert.ok(!(held && flying));
      if (t <= flight) assert.ok(held || flying);
    }
    assert.ok(getFlyingPosition(pitch, flight + 60), '結果回來之前球一直在，不收起');
  }
});

test('過本壘後減速停在捕手接球的位置：距離為 D(1 − e^(−vt/D))，越來越慢且不穿地', () => {
  for (const pitchType of PITCH_TYPES) {
    for (const pitch of samplePitches(pitchType)) {
      const flight = getFlightTime(pitch);
      const end = getPitchPosition(pitch, flight);
      const speed = (end[2] - getPitchPosition(pitch, flight - 1e-5)[2]) / 1e-5;
      let previous = end;
      let previousStep = Infinity;
      for (let i = 1; i <= 30; i++) {
        const t = i / 200;
        const position = getPitchPosition(pitch, flight + t);
        const expected = PASS_THROUGH_M * (1 - Math.exp((-speed * t) / PASS_THROUGH_M));
        assert.ok(Math.abs(position[2] - end[2] - expected) < 1e-3, `${pitchType} ${t}`);
        const step = distance(position, previous);
        assert.ok(step < previousStep, '只能越來越慢');
        previous = position;
        previousStep = step;
      }
      const rest = getPitchPosition(pitch, flight + 60);
      assert.ok(Math.abs(rest[2] - (STRIKE_ZONE.z + PASS_THROUGH_M)) < 1e-9);
      assert.ok(rest[1] > BALL_RADIUS, '球不可穿過地面');
      assert.deepEqual(getPitchPosition(pitch, flight + 90), rest, '停住後不再移動');
    }
  }
});

test('自動判定的時限由同一個時鐘推算，在球抵達之後 300 毫秒', () => {
  for (const pitchType of PITCH_TYPES) {
    for (const speed of [0, 1]) {
      const pitch = { pitchType, targetX: 0, targetY: 0, speed, startedAt: 5000 };
      const due = 5000 + (PITCH_WINDUP_SEC + getFlightTime(pitch)) * 1000 + NO_SWING_GRACE_MS;
      assert.ok(Math.abs(getNoSwingDelay(pitch, 5000) - (due - 5000)) < 1e-6);
      assert.ok(Math.abs(getNoSwingDelay(pitch, 5400) - (due - 5400)) < 1e-6, '晚一點才啟動計時也要在同一刻觸發');
      assert.equal(getNoSwingDelay(pitch, 60000), 0, '已經過期就立刻觸發');
    }
  }
  const noClock = { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 1 };
  assert.ok(getNoSwingDelay(noClock, 5000) > 1500, '缺少 startedAt 時從現在算起');
  assert.ok(Number.isFinite(getNoSwingDelay(noClock, 5000)));
});

test('揮棒時機：抵達瞬間為 1，早 60 毫秒為 0.76、晚 100 毫秒為 1.4，並限制在 0 到 2', () => {
  for (const pitchType of PITCH_TYPES) {
    const pitch = { pitchType, targetX: 0, targetY: 0, speed: 0.4, startedAt: 5000 };
    const arrival = 5000 + (PITCH_WINDUP_SEC + getFlightTime(pitch)) * 1000;
    for (const [offset, timing] of [[0, 1], [-60, 0.76], [60, 1.24], [-100, 0.6], [100, 1.4], [-400, 0], [400, 2]]) {
      assert.ok(Math.abs(getSwingTiming(pitch, arrival + offset) - timing) < 1e-6, `${pitchType} ${offset}`);
    }
  }
});

test('揮棒送出的時刻：球抵達時才送，晚揮立即送出', () => {
  const pitch = { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 1, startedAt: 5000 };
  const arrival = 5000 + (PITCH_WINDUP_SEC + getFlightTime(pitch)) * 1000;
  assert.ok(Math.abs(getArrivalDelay(pitch, arrival - 200) - 200) < 1e-6);
  assert.equal(getArrivalDelay(pitch, arrival + 100), 0);
});
