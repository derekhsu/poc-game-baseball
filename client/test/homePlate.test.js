// 本壘周圍的地面：打擊區、土的範圍，與打者站位的關係。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BATTER_BOXES, DIRT, PLATE } from '../src/scene/homePlate.js';
import { BATTER_STANCE } from '../src/scene/swingPose.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

describe('打擊區', () => {
  it('左右各一個 1.22 × 1.83，內側邊離本壘板 15 公分，前後以本壘板為中心', () => {
    assert.equal(BATTER_BOXES.length, 2);
    for (const { minX, maxX, minZ, maxZ } of BATTER_BOXES) {
      near(maxX - minX, 1.22);
      near(maxZ - minZ, 1.83);
      near((minZ + maxZ) / 2, PLATE.z);
      near(Math.min(Math.abs(minX), Math.abs(maxX)), PLATE.width / 2 + 0.15);
    }
    near(BATTER_BOXES[0].maxX, -BATTER_BOXES[1].minX);
  });

  it('打者的站位在左側的打擊區內', () => {
    const [x, , z] = BATTER_STANCE.position;
    const box = BATTER_BOXES.find((b) => b.maxX < 0);
    assert.ok(x > box.minX && x < box.maxX && z > box.minZ && z < box.maxZ);
  });

  it('土包住兩個打擊區', () => {
    for (const { minX, maxX, minZ, maxZ } of BATTER_BOXES) {
      for (const x of [minX, maxX]) {
        for (const z of [minZ, maxZ]) assert.ok(Math.hypot(x, z - PLATE.z) < DIRT.radius);
      }
    }
  });
});
