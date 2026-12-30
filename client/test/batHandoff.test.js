// client/test/batHandoff.test.js
// 打出去的球從投來的球當時的位置接續：起點相同、切換鏡頭時補完
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getHandoffPosition } from '../src/scene/batHandoff.js';
import { getBattedPosition } from '../src/scene/battedBall.js';
import { getFlightTime, getFlyingPosition } from '../src/scene/pitchPath.js';
import { FIELD_VIEW_SEC, PITCH_WINDUP_SEC, getSecondsSinceRelease } from '../src/scene/pitchTiming.js';

// 沒有 path 的舊格式即可：這裡只看接續，不看飛行本身
const play = { direction: 20, angle: 25, speed: 30, height: 0.9, airSec: 2, rollSpeed: 5, rollSec: 1, sec: 3 };
const pitch = { pitchType: 'curveball', targetX: 1.4, targetY: -1.2, speed: 0.3, startedAt: 1000 };
const arrivalMs = 1000 + (PITCH_WINDUP_SEC + getFlightTime(pitch)) * 1000;
const near = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < 1e-9);

// 結果比球到本壘早、剛好、晚到（停住）三種；打者已揮過（contactSec 0）與收到結果才揮（0.05）
for (const late of [-20, 0, 15, 400]) {
  for (const contactSec of [0, 0.05]) {
    const activePlay = { play, contactSec, startedAt: arrivalMs + late };
    test(`晚到 ${late} ms、contactSec ${contactSec}：從投來的球的位置出發，切換鏡頭時補完`, () => {
      const from = getFlyingPosition(pitch, getSecondsSinceRelease(pitch.startedAt, activePlay.startedAt));
      assert.ok(near(getHandoffPosition(activePlay, pitch, 0), from), '接續，不跳回本壘');
      assert.ok(near(getHandoffPosition(activePlay, pitch, contactSec), from), '擊中前停在原處');
      for (const elapsed of [FIELD_VIEW_SEC, FIELD_VIEW_SEC + 0.3, 2, 5]) {
        assert.ok(near(getHandoffPosition(activePlay, pitch, elapsed), getBattedPosition(play, elapsed - contactSec)));
      }
    });
  }
}

test('沒有投來的球時照擊球路徑', () => {
  const activePlay = { play, contactSec: 0.05, startedAt: 9000 };
  for (const elapsed of [0, 0.2, 1]) {
    assert.ok(near(getHandoffPosition(activePlay, null, elapsed), getBattedPosition(play, elapsed - 0.05)));
  }
});
