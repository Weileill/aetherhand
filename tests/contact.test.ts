import { Quaternion, Vector3 } from 'three'
import { expect, test } from 'vitest'
import { clearSight, resolveContact, sampleDepth } from '../src/game/contact'
import { projection } from '../src/game/flight'
import { sensorOf, Turn } from '../src/game/space'
import { DepthMask } from '../src/render/depth-mask'
import { isGripper } from '../src/tracking/objects'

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

test('a delayed detection follows the camera turn, including its depth along the new axis', () => {
  const captured = new Quaternion()
  const displayed = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.26)
  const turned = { ...lens, objectView: { captured, displayed } }
  const ray = new Turn(captured, displayed, sensorOf(lens.view, crop)).at({ x: 0.8, y: 0.325 })!
  const aim = { x: ray.x * crop.w, y: ray.y * crop.h }
  const original = resolveContact(shot, from, 0.02, lens, undefined, [person])
  const moved = resolveContact({ ...shot, aim }, from, 0.02, turned, undefined, [person])
  expect(moved.surface).toBe('object')
  expect(moved.aim.x).toBeCloseTo(aim.x)
  expect(moved.depth).toBeCloseTo(original.depth * ray.k)
  expect(resolveContact(shot, from, 0.02, turned, undefined, [person]).surface).toBe('estimate')
})

test('a distant object is out of reach unless the arc crosses a nearer obstacle', () => {
  const distant = { ...person, y: 0.25, height: 0.15 }
  const far = scene(() => 8)
  expect(resolveContact(shot, from, 0.05, lens, undefined, [distant]).surface).toBe('open')
  expect(resolveContact(shot, from, 0.05, lens, far, [distant]).surface).toBe('open')
  expect(resolveContact(shot, from, 0.05, lens, far, [person]).surface).toBe('open')
  const barrier = scene((x) => (x > 0.34 && x < 0.7 ? 1.25 : 8))
  const stopped = resolveContact(shot, from, 0.05, lens, barrier, [distant])
  expect(stopped.surface).toBe('depth')
  expect(stopped.depth).toBeCloseTo(1.25, 1)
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

test('the occluder keeps holes open and sits slightly behind what was measured', () => {
  const mask = new DepthMask()
  mask.set(
    scene((x) => (x < 0.4 ? 1 : x > 0.5 ? 3 : 0)),
    crop,
    false,
    lens.view,
  )
  expect(mask.mesh.visible).toBe(true)
  // Inverse depth. The shader follows the outline between near and far.
  const { data, width } = mask.mesh.material.uniforms.map.value.image
  const at = (x: number) => data[Math.floor(x * width)]
  expect(at(0.45)).toBe(0)
  expect(1 / at(0.2)).toBeGreaterThan(1.05)
  expect(1 / at(0.2)).toBeLessThan(1.3)
  expect(at(0.2) / at(0.8)).toBeCloseTo(3)
  mask.set(
    scene(() => 2),
    crop,
    false,
    lens.view,
  )
  expect(mask.mesh.material.uniforms.map.value.image.data).toBe(data)
  expect(at(0.45)).toBeCloseTo(1 / (2 * 1.18))
  mask.set(undefined, crop, false, lens.view)
  expect(mask.mesh.visible).toBe(false)
})
