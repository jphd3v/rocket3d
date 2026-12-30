import { Quaternion, Vector3 } from 'three';
import { clamp, smoothstep } from './math.js';

const ROTATION_SCALE = 0.013;
const TURN_FALL = 0.2;
// How firmly a ship is held at its bank, per radian, and how gently it levels itself
// when nobody steers.
const BANK_GAIN = 1.5;
const LEVEL_PUSH = 0.45;
// A ship that banks turns around the vertical of the world, so that its nose keeps
// its height. That fades out between these two while it lies on its side or points
// straight up or down: the share of its own vertical in that of the world.
const UPRIGHT = 0.5;
const STEEP = 0.1;

// Moves a turn rate towards the stick. Turning builds up while the stick is held and
// ends with it.
function approach(rate, target, rise) {
  const isRising =
    target !== 0 && rate * target >= 0 && Math.abs(target) > Math.abs(rate);
  const change = isRising ? rise : TURN_FALL;
  return rate + clamp(target - rate, -change, change);
}

function bend(push, { rate, curve }) {
  return Math.sign(push) * Math.pow(Math.abs(push), curve) * rate;
}

// Turns the stick into turns of a ship, see flights.js.
export function createSteering(rocket) {
  const rates = { pitch: 0, yaw: 0, roll: 0 };
  const inverse = new Quaternion();
  // The vertical of the world, as the ship sees it. Along the nose, the hull's +x is
  // on the left.
  const up = new Vector3();
  const yawAxis = new Vector3(0, 1, 0);
  const vertical = new Vector3();

  // The roll that leads to the bank for a push to the side. A ship on its back that
  // is still pulling goes on with its loop first.
  function findRoll(flight, side, pitch) {
    const lean = Math.atan2(up.x, up.y);
    const off = side * flight.bank - lean;
    const shortest = Math.atan2(Math.sin(off), Math.cos(off));
    const most = side === 0 ? LEVEL_PUSH : 1;
    const push = clamp(shortest * BANK_GAIN, -most, most);
    const calm = up.y < 0 ? 1 - Math.abs(pitch) : 1;
    // Straight up or down there is no level.
    return push * calm * Math.hypot(up.x, up.y) * flight.roll.rate;
  }

  return {
    rates: rates,
    // Once per physics step, with a push of the stick from -1 to 1 for down and up,
    // and left and right.
    update: function (flight, pitch, side) {
      const { rise } = flight;
      let roll = bend(side, flight.roll);
      yawAxis.set(0, 1, 0);
      if (flight.bank > 0) {
        up.set(0, 1, 0).applyQuaternion(
          inverse.copy(rocket.quaternion).invert()
        );
        const share = smoothstep(STEEP, UPRIGHT, Math.abs(up.y));
        vertical.copy(up).multiplyScalar(Math.sign(up.y));
        yawAxis.lerp(vertical, share).normalize();
        roll = findRoll(flight, side, pitch);
      }
      rates.pitch = approach(rates.pitch, bend(pitch, flight.pitch), rise);
      rates.yaw = approach(rates.yaw, bend(side, flight.yaw), rise);
      rates.roll = approach(rates.roll, roll, rise);
    },
    // The turn of this step.
    getTurn: function (target) {
      const { pitch, yaw, roll } = rates;
      return target
        .set(
          (pitch - yaw * yawAxis.x) * ROTATION_SCALE,
          -yaw * yawAxis.y * ROTATION_SCALE,
          (roll - yaw * yawAxis.z) * ROTATION_SCALE,
          1
        )
        .normalize();
    },
    stop: function () {
      rates.pitch = 0;
      rates.yaw = 0;
      rates.roll = 0;
    },
  };
}
