import { Body, Box, ConvexPolyhedron, Plane, Sphere, Vec3, World } from 'cannon-es'
import type { Point } from '../types'

export const gravity = 17.8
export const airDamping = 0.01
export function createWorld() {
  const world = new World({ gravity: new Vec3(0, -gravity, 0), allowSleep: true })
  world.defaultContactMaterial.restitution = 0.39
  world.defaultContactMaterial.friction = 0.42
  const floor = new Body({ shape: new Plane(), mass: 0 })
  floor.quaternion.setFromEuler(-Math.PI * 0.5, 0, 0)
  world.addBody(floor)
  return world
}

export function goal(radius: number, height: number) {
  const wall = new Body({ mass: 0 })
  const segments = 20
  for (let i = 0; i < segments; i++) {
    const a = (i * Math.PI * 2) / segments
    const side = new Box(new Vec3(0.065, height * 0.5, (Math.PI * radius) / segments))
    const center = new Vec3((radius - 0.113) * Math.cos(a), height / 2, (radius - 0.113) * Math.sin(a))
    wall.addShape(side, center, wall.quaternion.clone().setFromEuler(0, -a, -0.124, 'YXZ'))
  }
  return wall
}

export function prism(hull: Point[], depth: number, size: number) {
  const vertices = [-1, 1].flatMap((s) =>
    hull.map((p) => new Vec3(p.x * size, p.y * size, (s * depth * size) / 2)),
  )
  const n = hull.length
  const ring = hull.map((_, i) => i)
  const faces = [ring.slice().reverse(), ring.map((i) => i + n)]
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    faces.push([i, j, j + n, i + n])
  }
  return new ConvexPolyhedron({ vertices, faces })
}

export function obstacle() {
  const body = new Body({ mass: 0 })
  body.addShape(new Sphere(0.71), new Vec3(0, 1.61, 0))
  body.addShape(new Sphere(0.6), new Vec3(0, 0.6, 0))
  return body
}

export function aimedVelocity(p: Vec3, center: Vec3, height: number) {
  const d = Math.hypot(center.x - p.x, center.z - p.z)
  // Pick a high arc so that the object clears the near side of the rim.
  const apex = Math.max(p.y + 0.42, height + 1.22 + d * 0.2)
  const up = Math.sqrt((2 * (apex - p.y)) / gravity)
  const down = Math.sqrt((2 * (apex - height)) / gravity)
  const duration = up + down
  return {
    velocity: new Vec3((center.x - p.x) / duration, up * gravity, (center.z - p.z) / duration),
    duration,
  }
}

export interface Sample extends Point {
  t: number
}
export function fling(samples: Sample[]) {
  const last = samples[samples.length - 1]
  if (!last) return { x: 0, y: 0 }
  const first = samples.find((s) => last.t - s.t <= 118)
  if (!first || last.t - first.t < 12) return { x: 0, y: 0 }
  const k = 1000 / Math.max(last.t - first.t, 33)
  return { x: (last.x - first.x) * k, y: (last.y - first.y) * k }
}

export function aimAssist(p: Point, target: Point, v: Point, unit: number) {
  const dx = target.x - p.x,
    dy = target.y - p.y
  const d = Math.hypot(dx, dy)
  const speed = Math.hypot(v.x, v.y)
  if (d < 1.22 * unit) return true
  const alignment = (v.x * dx + v.y * dy) / (speed * d)
  return speed > 2.35 * unit && alignment > 0.89 && v.y < -0.36 * unit
}
