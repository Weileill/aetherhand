import { Matrix4, Quaternion, Vector3 } from 'three'
import type { Point } from '../types'
import type { Rect } from '../render/layout'
import type { View } from './flight'

/** Focal length in units of the full, uncropped sensor image. */
export interface Sensor {
  fx: number
  fy: number
}
export function sensorOf(view: View, crop: Rect): Sensor {
  return { fx: view.focal / crop.w, fy: view.focal / crop.h }
}

/** Where a direction seen by one camera pose lands in another one. This is
 * exact for a turn of the phone. It says nothing about a step sideways. */
export class Turn {
  private readonly m: number[]
  constructor(
    from: Quaternion,
    to: Quaternion,
    private readonly sensor: Sensor,
  ) {
    this.m = new Matrix4().makeRotationFromQuaternion(to.clone().invert().multiply(from)).elements
  }
  /** `k` converts a depth along the old optical axis to the new one. */
  at(p: Point): (Point & { k: number }) | undefined {
    const { fx, fy } = this.sensor
    const m = this.m
    const x = (p.x - 0.5) / fx,
      y = (0.5 - p.y) / fy
    const z = -(m[2] * x + m[6] * y - m[10])
    if (z < 0.08) return
    return {
      x: 0.5 + (fx * (m[0] * x + m[4] * y - m[8])) / z,
      y: 0.5 - (fy * (m[1] * x + m[5] * y - m[9])) / z,
      k: z,
    }
  }
}

/** Rotation of the camera in the axes of the displayed picture. The front
 * camera is shown as a mirror, which reverses two of the three axes. */
export class Bearings {
  pose?: Quaternion
  private mirrored = false
  set(pose: Quaternion | undefined, mirrored: boolean) {
    this.pose = pose
    this.mirrored = mirrored
  }
  /** Away from the centre of the Earth, or undefined without a sensor. */
  get up() {
    if (!this.pose) return
    const up = new Vector3(0, 1, 0).applyQuaternion(this.pose.clone().invert())
    if (this.mirrored) up.x *= -1
    return up
  }
  /** Rotation of the scene on screen since the camera had this pose. */
  since(pose: Quaternion | undefined) {
    if (!pose || !this.pose) return
    const q = this.pose.clone().invert().multiply(pose)
    return this.mirrored ? q.set(q.x, -q.y, -q.z, q.w) : q
  }
}

const side = new Vector3(),
  front = new Vector3(),
  top = new Vector3(),
  basis = new Matrix4()

/** Stand on a surface: Z leaves it and Y points as far uphill as it can. */
export function stand(out: Quaternion, normal: Vector3, up: Vector3) {
  front.copy(normal).normalize()
  top.copy(up).addScaledVector(front, -up.dot(front))
  // On level ground there is no uphill. Point away from the player.
  if (top.lengthSq() < 0.02) top.set(0, 0, -1).addScaledVector(front, front.z)
  if (top.lengthSq() < 0.02) top.set(0, 1, 0).addScaledVector(front, -front.y)
  top.normalize()
  side.crossVectors(top, front)
  return out.setFromRotationMatrix(basis.makeBasis(side, top, front))
}
