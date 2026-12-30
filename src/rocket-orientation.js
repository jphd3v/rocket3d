import { Vector3 } from 'three';

// Treat these local-space axes as read-only.
const ROCKET_FORWARD_LOCAL = new Vector3(0, 0, 1);
const ROCKET_BACKWARD_LOCAL = new Vector3(0, 0, -1);
const ROCKET_UP_LOCAL = new Vector3(0, 1, 0);
const ROCKET_RIGHT_LOCAL = new Vector3(1, 0, 0);

export function transformRocketLocalPoint(rocket, localPoint, target) {
  return target
    .copy(localPoint)
    .applyQuaternion(rocket.quaternion)
    .add(rocket.position);
}

function transformRocketLocalDirection(rocket, direction, target) {
  return target.copy(direction).applyQuaternion(rocket.quaternion).normalize();
}

export function getRocketForwardVector(rocket, target) {
  return transformRocketLocalDirection(rocket, ROCKET_FORWARD_LOCAL, target);
}

export function getRocketBackwardVector(rocket, target) {
  return transformRocketLocalDirection(rocket, ROCKET_BACKWARD_LOCAL, target);
}

export function getRocketUpVector(rocket, target) {
  return transformRocketLocalDirection(rocket, ROCKET_UP_LOCAL, target);
}

export function getRocketRightVector(rocket, target) {
  return transformRocketLocalDirection(rocket, ROCKET_RIGHT_LOCAL, target);
}
