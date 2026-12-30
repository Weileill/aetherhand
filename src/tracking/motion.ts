import { Euler, Quaternion, Vector3 } from 'three'

type Permission = { requestPermission?: () => Promise<PermissionState> }
const radian = Math.PI / 180
const euler = new Euler()
const roll = new Quaternion()
const axis = new Vector3(0, 0, 1)
const behind = new Quaternion(0, 1, 0, 0)
// A decoded frame reaches the page later than the matching sensor reading.
// The patch tracker absorbs what remains of the difference.
const delay = 30
// The sensor frame lies flat on a table. The rear lens looks through its back.
const lens = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2)

/** Pose of the rear camera in a world where +Y is up. */
export function attitude(alpha: number, beta: number, gamma: number, screenAngle: number) {
  euler.set(beta * radian, alpha * radian, -gamma * radian, 'YXZ')
  return new Quaternion()
    .setFromEuler(euler)
    .multiply(lens)
    .multiply(roll.setFromAxisAngle(axis, -screenAngle * radian))
}

/** Short history of the phone's rotation, looked up by the time a camera
 * frame was taken. Rotation only: browsers offer no reliable position. */
export class Motion {
  private samples: { time: number; pose: Quaternion }[] = []
  private listening = false
  private session = 0

  /** Call directly from a tap. iOS only shows its prompt in that case. */
  async start() {
    if (this.listening || typeof DeviceOrientationEvent === 'undefined') return
    const session = this.session
    const { requestPermission } = DeviceOrientationEvent as unknown as Permission
    if (requestPermission) {
      try {
        if ((await requestPermission.call(DeviceOrientationEvent)) !== 'granted') return
      } catch {
        return
      }
    }
    if (session !== this.session || this.listening) return
    this.listening = true
    addEventListener('deviceorientation', this.record)
  }
  private record = ({ alpha, beta, gamma }: DeviceOrientationEvent) => {
    if (alpha === null || beta === null || gamma === null) return
    this.add(
      performance.now(),
      attitude(alpha, beta, gamma, screen.orientation?.angle ?? window.orientation ?? 0),
    )
  }
  add(time: number, pose: Quaternion) {
    this.samples.push({ time, pose })
    if (this.samples.length > 48) this.samples.shift()
  }
  stop() {
    this.session++
    this.samples.length = 0
    this.listening = false
    removeEventListener('deviceorientation', this.record)
  }

  /** Pose of the lens for a camera frame that arrived at `time`. */
  at(time: number, frontLens = false): Quaternion | undefined {
    const pose = this.lookup(time - delay)
    return frontLens ? pose?.multiply(behind) : pose
  }
  private lookup(time: number): Quaternion | undefined {
    const { samples } = this
    const last = samples[samples.length - 1]
    if (!last || time - last.time > 260) return
    for (let i = samples.length - 1; i > 0; i--) {
      const a = samples[i - 1],
        b = samples[i]
      if (time >= b.time) return b.pose.clone()
      if (time >= a.time) return a.pose.clone().slerp(b.pose, (time - a.time) / Math.max(1, b.time - a.time))
    }
    return samples[0].pose.clone()
  }
}
