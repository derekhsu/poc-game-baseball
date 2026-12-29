// 打者骨架的調整：腳固定、髖部移動、上半身傾斜、舉手。以簡化的骨架測試。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSwingRig } from '../src/scene/swingRig.js';

const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);

// 與模型相同：單位公分、整體縮成公尺、轉半圈
function makeSkeleton() {
  const root = new THREE.Group();
  root.rotation.y = Math.PI;
  const model = new THREE.Group();
  model.scale.setScalar(0.01);
  root.add(model);
  const add = (parent, name, x, y, z) => {
    const bone = new THREE.Bone();
    bone.name = `mixamorig${name}`;
    bone.position.set(x, y, z);
    parent.add(bone);
    return bone;
  };
  const hips = add(model, 'Hips', 0, 93, 0);
  const spine = add(hips, 'Spine', 0, 12, 0);
  for (const [side, sign] of [['Left', 1], ['Right', -1]]) {
    const upLeg = add(hips, `${side}UpLeg`, sign * 10, -3, 0);
    const leg = add(upLeg, `${side}Leg`, 0, -43, 6); // 膝蓋略彎
    add(leg, `${side}Foot`, 0, -43, -6);
    const arm = add(spine, `${side}Arm`, sign * 18, 36, 0);
    const foreArm = add(arm, `${side}ForeArm`, 0, -28, 4);
    add(foreArm, `${side}Hand`, 0, -10, 26);
  }
  root.updateMatrixWorld(true);
  const bone = (name) => model.getObjectByName(`mixamorig${name}`);
  const world = (name) => bone(name).getWorldPosition(new THREE.Vector3());
  const turn = (name) => bone(name).getWorldQuaternion(new THREE.Quaternion());
  const snapshot = () => {
    const all = [];
    model.traverse((o) => o.isBone && all.push(...o.position.toArray(), ...o.quaternion.toArray()));
    return all;
  };
  return { root, model, world, turn, snapshot };
}

describe('打者骨架的調整', () => {
  const pose = { lean: -0.3, hip: 0.2, drop: 0.2, hands: 0 };

  it('髖部移動與下沉，雙腳的位置與朝向不變', () => {
    const skeleton = makeSkeleton();
    const rig = createSwingRig(skeleton.model);
    const hips = skeleton.world('Hips');
    const feet = ['LeftFoot', 'RightFoot'].map((name) => [skeleton.world(name), skeleton.turn(name)]);

    rig.apply(pose, 1);

    near(skeleton.world('Hips').x - hips.x, 0.2);
    near(skeleton.world('Hips').y - hips.y, -0.2);
    ['LeftFoot', 'RightFoot'].forEach((name, i) => {
      near(skeleton.world(name).distanceTo(feet[i][0]), 0, 1e-5);
      near(skeleton.turn(name).angleTo(feet[i][1]), 0, 1e-5);
    });
  });

  it('強度決定調整的幅度', () => {
    const skeleton = makeSkeleton();
    const rig = createSwingRig(skeleton.model);
    const hips = skeleton.world('Hips');

    rig.apply(pose, 0.5);

    near(skeleton.world('Hips').x - hips.x, 0.1);
    near(skeleton.world('Hips').y - hips.y, -0.1);
  });

  it('舉手：雙手一起往上，朝向不變', () => {
    const skeleton = makeSkeleton();
    const rig = createSwingRig(skeleton.model);
    const hands = ['LeftHand', 'RightHand'].map((name) => [skeleton.world(name), skeleton.turn(name)]);

    rig.apply({ lean: 0, hip: 0, drop: 0, hands: 0.15 }, 1);

    ['LeftHand', 'RightHand'].forEach((name, i) => {
      near(skeleton.world(name).y - hands[i][0].y, 0.15, 1e-4);
      near(skeleton.world(name).x - hands[i][0].x, 0, 1e-4);
      near(skeleton.turn(name).angleTo(hands[i][1]), 0, 1e-5);
    });
  });

  // mixer 不會重寫沒有變的骨頭，所以要能完全還原，否則每格累積
  it('還原後回到調整前', () => {
    const skeleton = makeSkeleton();
    const rig = createSwingRig(skeleton.model);
    const before = skeleton.snapshot();

    rig.apply({ ...pose, hands: 0.1 }, 1);
    rig.restore();

    skeleton.snapshot().forEach((value, i) => near(value, before[i], 1e-9));
  });

  it('強度為 0 或超出腿長時不出現 NaN', () => {
    const skeleton = makeSkeleton();
    const rig = createSwingRig(skeleton.model);
    const before = skeleton.snapshot();

    rig.apply(pose, 0);
    assert.deepEqual(skeleton.snapshot(), before);

    rig.apply({ lean: 0, hip: 3, drop: 0, hands: 3 }, 1);
    assert.ok(skeleton.snapshot().every(Number.isFinite));
  });
});
