import { Matrix4, Quaternion, Vector3 } from 'three'
import type { RawHand } from '../types'
import type { View } from '../game/flight'

const up = new Vector3(),
  across = new Vector3(),
  out = new Vector3(),
  basis = new Matrix4()

/** Rotation of the palm in scene axes. MediaPipe measures y down and z away
 * from the lens. A mirrored image shows the other hand, so reflect the
 * joints first and build a proper right-handed frame from the result. */
export function palmTurn({ world }: RawHand, mirrored: boolean): Quaternion | undefined {
  const sign = mirrored ? -1 : 1
  const between = (v: Vector3, a: number, b: number) =>
    v.set(
      sign * (world[3 * b] - world[3 * a]),
      world[3 * a + 1] - world[3 * b + 1],
      world[3 * a + 2] - world[3 * b + 2],
    )
  between(up, 0, 9)
  between(across, 17, 5)
  if (up.lengthSq() < 1e-6) return
  up.normalize()
  across.addScaledVector(up, -across.dot(up))
  if (across.lengthSq() < 1e-6) return
  across.normalize()
  out.crossVectors(across, up)
  return new Quaternion().setFromRotationMatrix(basis.makeBasis(across, up, out))
}

/** Distance to the hand in metres. Fit the metric joints to their projection.
 * Unlike the visible palm length this survives a tilted or folded palm. */
export function palmDistance({ image, world }: RawHand, view: View, mirrored: boolean) {
  const sign = mirrored ? -1 : 1
  let ix = 0,
    iy = 0,
    wx = 0,
    wy = 0
  for (let i = 0; i < 63; i += 3) {
    ix += image[i] / 21
    iy += image[i + 1] / 21
    wx += world[i] / 21
    wy += world[i + 1] / 21
  }
  let dot = 0,
    spread = 0
  for (let i = 0; i < 63; i += 3) {
    const x = sign * (world[i] - wx),
      y = world[i + 1] - wy
    dot += x * (image[i] - ix) * view.width + y * (image[i + 1] - iy) * view.height
    spread += x * x + y * y
  }
  const scale = dot / spread
  return scale > 0 && Number.isFinite(scale) ? Math.max(0.12, Math.min(1.6, view.focal / scale)) : undefined
}
