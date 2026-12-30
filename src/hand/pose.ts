import type { Point, RawHand } from '../types'

export type Pose =
  'open' | 'chop' | 'fist' | 'pinch' | 'thumbUp' | 'claw' | 'blade' | 'point' | 'unknown' | 'none'

function length(p: Float32Array, i: number, j: number) {
  const a = i * 3,
    b = j * 3
  return Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2])
}

// Dot product of the proximal bone with the remaining finger. Use world
// landmarks so a pointing finger remains straight as it turns towards the lens.
function bendCos(p: Float32Array, joint: number) {
  const a = joint * 3,
    b = a + 3,
    c = a + 9
  let dot = 0
  for (let axis = 0; axis < 3; axis++) {
    dot += (p[b + axis] - p[a + axis]) * (p[c + axis] - p[b + axis])
  }
  return dot / Math.max(1e-9, length(p, joint, joint + 1) * length(p, joint + 1, joint + 3))
}

function isPalmFacing(p: Float32Array, side: RawHand['side']) {
  const ax = p[15] - p[0],
    ay = p[16] - p[1],
    az = p[17] - p[2]
  const bx = p[51] - p[0],
    by = p[52] - p[1],
    bz = p[53] - p[2]
  const nx = ay * bz - az * by
  const ny = az * bx - ax * bz
  const nz = ax * by - ay * bx
  return nz * (side === 'left' ? 1 : -1) > Math.hypot(nx, ny, nz) * 0.46
}

export function classify(hand: RawHand, points: Point[], size: number, previous: Pose) {
  const p = hand.world
  const palm = length(p, 0, 9)
  const facing = isPalmFacing(p, hand.side)
  const pinch = length(p, 4, 8) / palm < (previous === 'pinch' ? 0.4 : 0.25)
  let straight = 0,
    curled = 0,
    bent = 0
  for (let i = 0; i < 4; i++) {
    const joint = 5 + 4 * i
    const cosine = bendCos(p, joint)
    const extension = (length(p, 0, joint + 3) - length(p, 0, joint)) / palm
    if ((cosine > 0.65 && extension > 0.25) || extension > 0.64) straight |= 1 << i
    else if (cosine < -0.12 || extension < 0.025) curled |= 1 << i
    else bent++
  }

  const thumbReach = length(p, 4, 5) / palm
  let pose: Pose = 'unknown'
  if (curled === 15) {
    const up = points[4].y < points[5].y - 0.4 * size && points[4].y < points[3].y - 0.1 * size
    pose = up && thumbReach > 0.5 && bendCos(p, 1) > 0.5 ? 'thumbUp' : 'fist'
  } else if (pinch) {
    pose = 'pinch'
  } else if (straight === 15) {
    // Normalize fingertip spacing by knuckle width. Using only palm
    // length split the same blade pose across CPU and GPU detections.
    const spread = length(p, 8, 20) / length(p, 5, 17)
    pose = spread < (previous === 'chop' ? 1.62 : 1.48) && thumbReach < 0.64 ? 'chop' : 'open'
  } else if (straight === 3 && curled & 12 && length(p, 8, 12) / palm < 0.55) {
    pose = 'blade'
  } else if (straight === 1 && curled & 2 && curled & 12) {
    pose = 'point'
  } else if (bent >= 2 && thumbReach > 0.45 && length(p, 4, 20) / palm > 0.7) {
    pose = 'claw'
  }
  return { pose, facing, pinch }
}
