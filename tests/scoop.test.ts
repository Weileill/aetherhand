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

test('a moving scoop coasts through blur, but only a real wrist break can release it', () => {
  for (const casting of [false, true]) {
    const detector = new WaterGesture()
    for (let i = 0; i <= 10; i++) {
      const f = Math.max(0, i - 6) / 4
      const p = palm(-0.35 + (casting ? f * 0.52 : 0), 1.8 - (casting ? f * 0.48 : 0), 'right')
      for (let k = 0; k < 63; k += 3) p.image[k] -= f * 0.12
      // The fingers extend as the wrist unrolls.
      if (casting)
        for (const tip of [8, 12, 16, 20]) {
          p.world[tip * 3 + 1] *= 1 + 0.18 * f
          p.world[tip * 3 + 2] *= 1 + 0.18 * f
        }
      expect(detector.update(p, i * 33, 600, 600, false)?.action).not.toBe('splash')
    }
    const first = detector.update(undefined, 363, 600, 600, false)
    expect(first).toMatchObject({ action: 'carry', predicted: true })
    const second = detector.update(undefined, 398, 600, 600, false)
    expect(second!.point.x).toBeLessThan(first!.point.x)
    expect(second?.action).toBe(casting ? 'splash' : 'carry')
    expect(detector.update(undefined, 555, 600, 600, false)?.action).toBe(casting ? undefined : 'cancel')
  }
})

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
