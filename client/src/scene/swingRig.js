// 把揮棒姿勢（swingPose.js 的 getSwingPose）套到打者的骨架上：髖部移動與下沉、雙腳固定（兩段骨頭的 IK 直接算）、
// 上半身傾斜、舉手。只碰 three.js 物件，不碰 DOM，可直接以 node 執行。
import * as THREE from 'three';

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const EPSILON = 1e-4;

const positionOf = (object) => object.getWorldPosition(new THREE.Vector3());
const turnOf = (object) => object.getWorldQuaternion(new THREE.Quaternion());

/** 把骨頭在世界座標再轉 rotation */
function rotateInWorld(bone, rotation) {
  const parent = turnOf(bone.parent);
  bone.quaternion.premultiply(parent).premultiply(rotation).premultiply(parent.invert());
  bone.updateWorldMatrix(false, true);
}

/** 讓骨頭在世界座標的朝向等於 turn */
function setWorldTurn(bone, turn) {
  bone.quaternion.copy(turnOf(bone.parent).invert().multiply(turn));
  bone.updateWorldMatrix(false, true);
}

/** 兩段骨頭的 IK：讓 end 移到 target（搆不到就伸直），中間關節維持原本彎的方向 */
function reach(root, middle, end, target) {
  const start = positionOf(root);
  const joint = positionOf(middle);
  const upper = start.distanceTo(joint);
  const lower = joint.distanceTo(positionOf(end));
  const toTarget = target.clone().sub(start);
  const distance = THREE.MathUtils.clamp(toTarget.length(), Math.abs(upper - lower) + EPSILON, upper + lower - EPSILON);
  const forward = toTarget.normalize();
  const bend = joint.clone().sub(start);
  bend.addScaledVector(forward, -bend.dot(forward)).normalize();
  const cos = THREE.MathUtils.clamp((upper ** 2 + distance ** 2 - lower ** 2) / (2 * upper * distance), -1, 1);
  const newJoint = start.clone()
    .addScaledVector(forward, upper * cos)
    .addScaledVector(bend, upper * Math.sqrt(1 - cos ** 2));
  const between = (from, to) => new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
  rotateInWorld(root, between(joint.sub(start), newJoint.sub(start)));
  const moved = positionOf(middle);
  const goal = start.addScaledVector(forward, distance);
  rotateInWorld(middle, between(positionOf(end).sub(moved), goal.sub(moved)));
}

/**
 * @param {THREE.Object3D} model 打者的模型（含 Mixamo 骨架）
 * @returns {{ apply: (pose: object, weight: number) => void, restore: () => void }}
 *   apply 在動畫算完之後套用姿勢；下一次算動畫之前要 restore，拿掉加上去的部分
 */
export function createSwingRig(model) {
  const bone = (name) => model.getObjectByName(`mixamorig${name}`);
  const hips = bone('Hips');
  const spine = bone('Spine');
  const chains = (parts) => ['Left', 'Right'].map((side) => parts.map((part) => bone(side + part)));
  const legs = chains(['UpLeg', 'Leg', 'Foot']);
  const arms = chains(['Arm', 'ForeArm', 'Hand']);
  const touched = [spine, ...legs.flat(), ...arms.flat()];
  const saved = touched.map(() => new THREE.Quaternion());
  const savedHips = new THREE.Vector3();
  let applied = false;

  // 移動起點之後，把末端放回 goal 並維持原本的朝向
  const holdEnds = (limbs, goalOf, move) => {
    const ends = limbs.map(([, , end]) => ({ goal: goalOf(positionOf(end)), turn: turnOf(end) }));
    move?.();
    limbs.forEach(([root, middle, end], i) => {
      reach(root, middle, end, ends[i].goal);
      setWorldTurn(end, ends[i].turn);
    });
  };

  return {
    apply({ lean, hip, drop, hands }, weight) {
      if (!(weight > 0) || !(lean || hip || drop || hands)) return;
      model.updateWorldMatrix(true, true);
      touched.forEach((object, i) => saved[i].copy(object.quaternion));
      savedHips.copy(hips.position);
      applied = true;

      if (hip || drop) {
        holdEnds(legs, (foot) => foot, () => {
          const moved = positionOf(hips).add(new THREE.Vector3(hip * weight, -drop * weight, 0));
          hips.position.copy(hips.parent.worldToLocal(moved));
          hips.updateWorldMatrix(false, true);
        });
      }
      // 繞世界的 z 軸（打者面向 +x），正為後仰
      rotateInWorld(spine, new THREE.Quaternion().setFromAxisAngle(Z_AXIS, lean * weight));
      if (hands) holdEnds(arms, (hand) => hand.add(new THREE.Vector3(0, hands * weight, 0)));
    },
    restore() {
      if (!applied) return;
      touched.forEach((object, i) => object.quaternion.copy(saved[i]));
      hips.position.copy(savedHips);
      applied = false;
    },
  };
}
