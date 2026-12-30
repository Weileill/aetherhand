import { expect, test } from 'vitest'
import { PalmMenu } from '../src/gesture/palm'
import { WaterGesture } from '../src/gesture/water'
import type { RawHand } from '../src/types'

// Synthetic knuckles rotate about the palm's lateral axis. Mirroring
// reverses that axis and handedness together.
function palm(pitch: number, raised: number, side: RawHand['side']): RawHand {
  const image = new Float32Array(63),
    world = new Float32Array(63)
  const sign = side === 'right' ? 1 : -1
  image.set([0.5, 0.7, 0])
  for (const [j, u] of [
    [5, -0.34],
    [9, -0.12],
    [13, 0.12],
    [17, 0.34],
  ]) {
    world.set([sign * u, -Math.cos(pitch), Math.sin(pitch)], j * 3)
    world.set([sign * u, -1.45 * Math.cos(pitch), 1.45 * Math.sin(pitch)], (j + 3) * 3)
    image.set([0.5 + 0.2 * sign * u, 0.5, 0], j * 3)
    image.set([0.5 + 0.2 * sign * u, 0.7 - 0.2 * raised, 0], (j + 3) * 3)
  }
  return { image, world, side, confidence: 0.95 }
}

test.each(['left', 'right'] as const)(
  'collects with the %s hand and requires a forward wrist break',
  (side) => {
    const detector = new WaterGesture()
    const pose = palm(-0.35, 1.65, side)
    const wheel = new PalmMenu()
    const update = (t: number, h: RawHand | undefined = pose) => {
      expect(wheel.update(h, t, 600, 600, true).phase).toBe('idle')
      return detector.update(h, t, 600, 600, false)?.action
    }
    expect(update(0)).toBeUndefined()
    expect(update(90)).toBe('fill')
    expect(update(180)).toBe('carry')
    expect(update(260, palm(0.77, 0.62, side))).toBe('splash')
    expect(update(400)).toBeUndefined()
  },
)

test('pointing and tracking loss cannot cast water', () => {
  const detector = new WaterGesture()
  const pose = palm(-0.35, 1.65, 'right')
  for (let t = 0; t < 600; t += 90) expect(detector.update(pose, t, 600, 600, true)).toBeUndefined()
  detector.update(pose, 700, 600, 600, false)
  expect(detector.update(pose, 790, 600, 600, false)?.action).toBe('fill')
  expect(detector.update(undefined, 840, 600, 600, false)).toBeUndefined()
  expect(detector.update(undefined, 1040, 600, 600, false)?.action).toBe('cancel')
  expect(detector.update(palm(0.8, 0.6, 'right'), 1100, 600, 600, false)).toBeUndefined()
})
