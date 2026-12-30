import * as THREE from 'three';

// Physics runs at a fixed 60 steps a second. Drawing blends the two latest
// steps, which keeps motion smooth on displays with any other refresh rate.
// A jump longer than `maxJump`, such as a respawn, is not blended.
export function createPoseBlend(object, maxJump) {
  const fromPosition = new THREE.Vector3();
  const fromRotation = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();

  return {
    // Before every physics step.
    remember: function () {
      fromPosition.copy(object.position);
      fromRotation.copy(object.quaternion);
    },
    // The object went through a passage of a portal since `remember`.
    carryOver: function ({ from, to, turn }) {
      fromPosition.sub(from).applyQuaternion(turn).add(to);
      fromRotation.premultiply(turn);
    },
    // Before drawing. `alpha` is the share of the next step already passed.
    apply: function (alpha) {
      position.copy(object.position);
      rotation.copy(object.quaternion);
      if (fromPosition.distanceToSquared(position) >= maxJump * maxJump) return;
      object.position.lerpVectors(fromPosition, position, alpha);
      object.quaternion.slerpQuaternions(fromRotation, rotation, alpha);
    },
    // After drawing.
    restore: function () {
      object.position.copy(position);
      object.quaternion.copy(rotation);
    },
  };
}
