import { expect, test } from 'vitest'
import { DomainGesture } from '../src/gesture/domain'
import type { RawHand } from '../src/types'

function pose(shape: 'cross' | 'parallel' | 'v' | 'open', mirror = false): RawHand {
  const joints = Array.from({ length: 21 }, () => [0, 0, 0])
  joints[4] = [-0.43, 0.82, 0.06]
  joints[5] = [0.23, 0.98, 0]
  joints[6] = [0.31, 1.33, 0]
  joints[7] = [0.2, 1.58, 0]
  joints[8] = [shape === 'parallel' ? 0.29 : shape === 'v' ? 0.42 : 0.12, 1.77, 0]
  joints[9] = [0, 1, 0]
  joints[10] = [-0.02, 1.35, 0]
  joints[11] = [0.05, 1.66, 0]
  joints[12] = [shape === 'parallel' ? -0.02 : shape === 'v' ? -0.42 : 0.15, 1.82, 0.075]
  joints[16] = [-0.22, shape === 'open' ? 1.72 : 0.75, 0]
  joints[20] = [-0.42, shape === 'open' ? 1.6 : 0.75, 0]
  return {
    world: Float32Array.from(joints.flat(), (v) => v * 0.09),
    image: Float32Array.from(
      joints.flatMap(([x, y, z]) => [0.5 + (mirror ? -x : x) * 0.18, 0.72 - y * 0.12, z]),
    ),
    confidence: 0.94,
    side: mirror ? 'left' : 'right',
  }
}

test.each([5, 10, 15, 30])('a second toggle requires a visible release at %i fps', (fps) => {
  const gesture = new DomainGesture()
  let t = 0
  function hold(hand: RawHand | undefined, ms: number) {
    const events = []
    for (let i = 0; i < Math.ceil((ms * fps) / 1000); i++) {
      const result = gesture.update(hand, t, 480, 720)
      if (result.toggle) events.push(result.toggle)
      t += 1000 / fps
    }
    return events
  }
  const start = hold(pose('cross'), 750)
  expect(start).toHaveLength(1)
  expect(start[0].x).toBeGreaterThan(0.5)
  hold(undefined, 1000)
  expect(hold(pose('cross', true), 400)).toEqual([])
  hold(pose('open'), 90)
  expect(hold(pose('cross', true), 400)).toEqual([])
  hold(pose('parallel'), 600)
  const end = hold(pose('cross', true), 750)
  expect(end).toHaveLength(1)
  expect(end[0].x).toBeLessThan(0.5)
})

test('adjacent fingers, a V sign and an open palm leave other gestures available', () => {
  const gesture = new DomainGesture()
  for (const shape of ['parallel', 'v', 'open'] as const) {
    const hand = pose(shape)
    for (let t = 0; t <= 500; t += 50) expect(gesture.update(hand, t, 480, 720)).toEqual({ reserved: false })
  }
})
