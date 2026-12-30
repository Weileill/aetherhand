function distance(p: Float32Array, i: number, j: number) {
  const a = i * 3
  const b = j * 3
  return Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2])
}

// Compare the proximal bone to the rest of the finger in 3D. A finger
// angled towards the lens can appear folded in the camera projection.
function extended(p: Float32Array, joint: number, palm: number) {
  const reach = (distance(p, 0, joint + 3) - distance(p, 0, joint)) / palm
  if (reach < 0.24) return false
  if (reach > 0.64) return true
  const a = joint * 3
  let dot = 0
  for (let i = a; i < a + 3; i++) {
    dot += (p[i + 3] - p[i]) * (p[i + 9] - p[i + 3])
  }
  return dot > 0.61 * distance(p, joint, joint + 1) * distance(p, joint + 1, joint + 3)
}

export function measure(p: Float32Array) {
  const palm = distance(p, 0, 9)
  if (palm < 1e-5) return null
  const otherFingers =
    Number(extended(p, 9, palm)) + Number(extended(p, 13, palm)) + Number(extended(p, 17, palm))
  const pointing = otherFingers === 0 && extended(p, 5, palm)
  // A relaxed grip leaves space for the object. The index and thumb
  // should extend beyond the knuckles, unlike fingers folded into a fist.
  const index = distance(p, 5, 8) / palm
  const opposed =
    otherFingers <= 1 &&
    index > 0.51 &&
    index < 0.9 &&
    distance(p, 0, 8) > 1.22 * palm &&
    distance(p, 0, 4) > 0.94 * palm
  return { pointing, opposed, gap: distance(p, 4, 8) / palm }
}
