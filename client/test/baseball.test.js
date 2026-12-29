// client/test/baseball.test.js
// 三處共用的棒球：白球加一條封閉的縫線，幾何體與材質只建一次。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createBaseball, getSeamPoint } from '../src/scene/baseball.js';

describe('棒球', () => {
  it('縫線貼在單位球面上，而且首尾相接', () => {
    for (let i = 0; i <= 100; i += 1) assert.ok(Math.abs(Math.hypot(...getSeamPoint(i / 100)) - 1) < 1e-9);
    getSeamPoint(0).forEach((value, axis) => assert.ok(Math.abs(value - getSeamPoint(1)[axis]) < 1e-9));
  });

  it('每顆球共用同一份幾何體與材質；球體半徑是 1，由呼叫端縮放', () => {
    const [a, b] = [createBaseball(), createBaseball()];
    assert.equal(a.geometry, b.geometry);
    assert.equal(a.material, b.material);
    assert.equal(a.geometry.parameters.radius, 1);
    assert.equal(a.children.length, 1);
    assert.equal(a.children[0].geometry, b.children[0].geometry);
    assert.equal(a.children[0].material, b.children[0].material);
    assert.notEqual(a.children[0].geometry.type, 'SphereGeometry'); // 實機腳本以球體數球
  });
});
