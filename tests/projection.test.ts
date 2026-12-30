import { expect, test } from 'vitest'
import { cover, project } from '../src/render/layout'

test('front camera mirrors after cover cropping without changing raw landmarks', () => {
  const source = new Float32Array([0.625, 0.25, 0.1])
  const hand = { image: source, side: 'right' as const, world: new Float32Array(3), confidence: 0.95 }
  const rect = cover(400, 800, 1280, 720)
  const a = project(hand, rect, 400, 800, true)
  const b = project(hand, rect, 400, 800, false)
  expect(a.image[0]).toBeCloseTo((400 - (0.625 * rect.w + rect.x)) / 400)
  expect(a.image[1]).toBe(0.25)
  expect(a.image[2]).toBeCloseTo((0.1 * rect.w) / 400)
  expect(a.image[0] + b.image[0]).toBeCloseTo(1)
  expect(source[0]).toBe(0.625)
  expect(a.world).toBe(hand.world)
})
