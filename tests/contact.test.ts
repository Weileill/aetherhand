import { expect, test } from 'vitest'
import { clearSight, resolveContact, sampleDepth } from '../src/game/contact'
import { projection } from '../src/game/flight'
import { isGripper } from '../src/tracking/objects'
import { DepthMask } from '../src/render/depth-mask'

const crop = { x: 0, y: 0, w: 400, h: 600 }
const lens = { view: projection(400, 600, crop), crop, mirror: false }
const shot = { aim: { x: 320, y: 195 }, spin: 1, depth: 2, duration: 0.33 }
const from = { x: -0.14, y: -0.2, z: -0.4 }
const person = { x: 0.7, y: 0.2, width: 0.2, height: 0.62, score: 0.91, label: 'person' }

function scene(fn: (x: number, y: number) => number) {
  const width = 128,
    height = 192
  const distance = Float32Array.from({ length: width * height }, (_, i) =>
    fn((i % width) / width, Math.floor(i / width) / height),
  )
  return { width, height, distance, luma: new Uint8Array(0), time: 0 }
}

test('a closer obstacle intercepts a throw along its arc, but not a single spurious pixel', () => {
  const flat = scene(() => 3.4)
  const wall = resolveContact(shot, from, 0.05, lens, flat)
  const barrier = scene((x) => (x > 0.34 && x < 0.7 ? 1.25 : 3.4))
  const stopped = resolveContact(shot, from, 0.05, lens, barrier)
  expect(stopped.duration).toBeLessThan(wall.duration)
  expect(stopped.aim.x).toBeLessThan(shot.aim.x)
  expect(stopped.depth).toBeCloseTo(1.25, 0)
  flat.distance[62 * flat.width + 102] = 0.5
  expect(resolveContact(shot, from, 0.05, lens, flat)).toEqual(wall)
})

test('a masked-out hand is a hole, and front-camera reflection does not reverse depth', () => {
  const map = scene((x) => (x < 0.5 ? 0 : 1.7))
  expect(sampleDepth(map, { x: 0.25, y: 0.45 })).toBe(0)
  expect(resolveContact(shot, from, 0.02, lens, map).depth).toBeCloseTo(1.7)
  expect(resolveContact(shot, from, 0.02, { ...lens, mirror: true }, map).surface).toBe('estimate')
  const right = resolveContact(shot, from, 0.02, lens, undefined, [person])
  expect(right.surface).toBe('object')
  expect(right.depth).toBeCloseTo((1.68 * lens.view.focal) / (0.62 * 600))
  expect(resolveContact(shot, from, 0.02, { ...lens, mirror: true }, undefined, [person]).surface).toBe(
    'estimate',
  )
})

test('a horizontal surface and a wall shed water in different directions', () => {
  const low = { ...shot, aim: { x: 210, y: 474 } }
  const floor = scene((_, y) => 0.58 / Math.max(0.13, y - 0.5))
  const hit = resolveContact(low, from, 0.04, lens, floor)
  expect(hit.normal.y).toBeGreaterThan(0.96)
  expect(
    resolveContact(
      low,
      from,
      0.04,
      lens,
      scene(() => 1.8),
    ).normal.z,
  ).toBeCloseTo(1)
})

test('the gripper is excluded from person detection and aiming', () => {
  const hand = new Float32Array(63)
  for (let i = 0; i < 21; i++) {
    hand[3 * i] = 0.48 + (i % 5) * 0.065
    hand[3 * i + 1] = 0.41 + Math.floor(i / 5) * 0.079
  }
  expect(isGripper({ ...person, x: 0.45, y: 0.35, width: 0.5 }, hand)).toBe(true)
  expect(isGripper(person, hand)).toBe(false)
  const clear = clearSight({ x: 235, y: 318 }, hand, lens, { x: 0, y: 0, z: -0.4 }, 0.04)
  expect(Math.hypot(clear.x - 200, clear.y - 300)).toBeGreaterThan(60)
})

test('the occluder never connects foreground to background across a gap', () => {
  const mask = new DepthMask()
  mask.set(
    scene((x) => (x < 0.4 ? 1 : x > 0.5 ? 3 : 0)),
    crop,
    false,
    lens.view,
  )
  const geometry = mask.mesh.geometry
  expect(geometry.drawRange.count).toBeGreaterThan(100)
  const positions = geometry.getAttribute('position')
  const faces = geometry.getIndex()!
  for (let i = 0; i < geometry.drawRange.count; i += 3) {
    const z = positions.getZ(faces.getX(i))
    if (z >= 0 || z !== positions.getZ(faces.getX(i + 1)) || z !== positions.getZ(faces.getX(i + 2)))
      throw Error('invalid depth triangle')
  }
  mask.set(undefined, crop, false, lens.view)
  expect(mask.mesh.visible).toBe(false)
})
