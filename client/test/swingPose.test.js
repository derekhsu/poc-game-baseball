// 打者揮棒姿勢的換算：讓棒頭掃過打擊框的位置。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  HIT_FRAMES, CLIP_FPS, POSE_END_SEC, PRACTICE_RETURN_SEC, SWING_CONTACT_POSE,
  getPoseWeight, getShownSwing, getSwingPose,
} from '../src/scene/swingPose.js';
import { PITCH_WINDUP_SEC, SWING_CLIP_START, SWING_CONTACT_SEC } from '../src/scene/pitchTiming.js';
import { getArrivalPoint } from '../src/scene/strikeZone.js';
import { clampSwingTarget } from '../src/scene/hitZone.js';

const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);

// 姿勢套用後的棒頭位置：上半身繞軸心前傾或後仰，再加上髖部與整個人的移動、舉手的高度
function headAfter(clip, { lean, hip, drop, hands, body }) {
  const { pivot, head } = SWING_CONTACT_POSE[clip];
  const rx = head[0] - pivot[0];
  const ry = head[1] - pivot[1];
  return [
    pivot[0] + rx * Math.cos(lean) - ry * Math.sin(lean) + hip + body,
    pivot[1] + rx * Math.sin(lean) + ry * Math.cos(lean) - drop + hands,
  ];
}

const REST = { lean: 0, hip: 0, drop: 0, hands: 0, body: 0 };
// 範圍內的格點，含邊界與圓角
const AIMS = [];
for (let x = -2; x <= 2; x += 0.25) {
  for (let y = -2; y <= 2; y += 0.25) AIMS.push(clampSwingTarget({ targetX: x, targetY: y }));
}

describe('揮棒姿勢', () => {
  for (const clip of ['hit', 'strike']) {
    it(`${clip}：整個範圍內，高度對得到，框中心落在棒身上`, () => {
      for (const aim of AIMS) {
        const [hx, hy] = headAfter(clip, getSwingPose(clip, aim));
        const [tx, ty] = getArrivalPoint(aim.targetX, aim.targetY);
        near(hy, ty);
        // 棒頭往外 9 公分是棒尖，往內 19 公分仍是棒身粗段
        assert.ok(tx - hx < 0.1 && hx - tx < 0.2, `${aim.targetX},${aim.targetY} 棒頭 ${hx} 目標 ${tx}`);
      }
    });
  }

  it('低球下蹲而不是彎到底，高球舉手', () => {
    const low = getSwingPose('hit', clampSwingTarget({ targetX: 0, targetY: -9 }));
    assert.ok(low.drop > 0.2 && Math.abs(low.lean) < (20 * Math.PI) / 180 && low.hands === 0, JSON.stringify(low));
    const high = getSwingPose('hit', clampSwingTarget({ targetX: 0, targetY: 9 }));
    assert.ok(high.hands > 0.2 && high.drop === 0 && high.lean < (30 * Math.PI) / 180, JSON.stringify(high));
  });

  it('左右先移髖（腳不動），不夠才整個人移', () => {
    assert.equal(getSwingPose('hit', { targetX: 0, targetY: 0 }).body, 0);
    assert.ok(getSwingPose('hit', { targetX: 1.75, targetY: 0 }).body > 0);
  });

  it('超出範圍的值先限制', () => {
    assert.deepEqual(
      getSwingPose('hit', { targetX: 1e9, targetY: -1e9 }),
      getSwingPose('hit', clampSwingTarget({ targetX: 1e9, targetY: -1e9 })),
    );
  });

  it('算不出有限數字時用原本的姿勢', () => {
    for (const aim of [null, undefined, {}, { targetX: NaN, targetY: 0 }, { targetX: 0, targetY: Infinity }]) {
      assert.deepEqual(getSwingPose('hit', aim), REST);
    }
    assert.deepEqual(getSwingPose('idle', { targetX: 0, targetY: 0 }), REST);
  });
});

describe('姿勢的強度', () => {
  it('由 0 到擊球那一刻的 1，再回到 0', () => {
    assert.equal(getPoseWeight(-0.1), 0);
    assert.equal(getPoseWeight(0), 0);
    assert.equal(getPoseWeight(SWING_CONTACT_SEC), 1);
    assert.equal(getPoseWeight(POSE_END_SEC), 0);
    assert.equal(getPoseWeight(10), 0);
    assert.equal(getPoseWeight(NaN), 0);
    let previous = 1;
    for (let t = SWING_CONTACT_SEC; t <= POSE_END_SEC; t += 0.01) {
      const weight = getPoseWeight(t);
      assert.ok(weight >= 0 && weight <= previous + 1e-9, `${t}`);
      previous = weight;
    }
  });
});

describe('試揮', () => {
  it('比投球準備時間短，不會疊到正式揮棒', () => {
    const swingSec = HIT_FRAMES / CLIP_FPS - SWING_CLIP_START.hit + PRACTICE_RETURN_SEC;
    assert.ok(swingSec < PITCH_WINDUP_SEC, `${swingSec}`);
    assert.ok(POSE_END_SEC < PITCH_WINDUP_SEC);
  });
});

describe('打者現在顯示哪一次揮棒', () => {
  const aim = { targetX: 0, targetY: 0 };
  const official = { name: 'hit', startedAt: 100, aim };
  const practice = { seq: 3, startedAt: 500, aim };

  it('都沒有：待機', () => {
    assert.equal(getShownSwing(null, null), null);
  });

  it('只有正式揮棒', () => {
    assert.deepEqual(getShownSwing(official, null), { name: 'hit', key: 'swing-100', startedAt: 100, aim });
  });

  // 正式揮棒要到下一球才清掉，之後的試揮要蓋過它
  it('正式揮棒之後的試揮：顯示試揮', () => {
    const shown = getShownSwing(official, practice);
    assert.equal(shown.key, 'practice-3');
    assert.equal(shown.returnSec, PRACTICE_RETURN_SEC);
  });

  // 投球時清掉正式揮棒，key 不可改變，否則會自己再揮一次
  it('清掉正式揮棒後，試揮的 key 不變', () => {
    assert.equal(getShownSwing(null, practice).key, getShownSwing(official, practice).key);
  });
});
