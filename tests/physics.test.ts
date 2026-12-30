import { describe, it, expect } from 'vitest'
import { Body, Box, Sphere, Vec3 } from 'cannon-es'
import { createWorld, goal, airDamping, aimAssist, aimedVelocity, fling } from '../src/game/physics'
import { ballRadius, bucketHeight, dieSide, rimRadius } from '../src/models/toys'

describe('throw controls', () => {
  it('ignores stale motion and resting fingers', () => {
    expect(
      fling([
        { x: 10, y: 25, t: 1 },
        { x: 100, y: 45, t: 245 },
        { x: 140, y: 5, t: 345 },
      ]),
    ).toEqual({ x: 400, y: -400 })
    expect(
      fling([
        { x: 0, y: 0, t: 1 },
        { x: 100, y: 100, t: 200 },
      ]),
    ).toEqual({ x: 0, y: 0 })
  })
  it('assists an aimed flick or a release near the opening, leaving other throws free', () => {
    const target = { x: 200, y: 100 },
      p = { x: 0, y: 300 }
    expect(aimAssist(p, target, { x: 400, y: -400 }, 100)).toBe(true)
    expect(aimAssist(p, target, { x: 0, y: -600 }, 100)).toBe(false)
    expect(aimAssist(p, target, { x: 20, y: -10 }, 100)).toBe(false)
    expect(aimAssist({ x: 195, y: 109 }, target, { x: 0, y: 0 }, 100)).toBe(true)
  })
})

describe('basket collisions', () => {
  function trial(position: Vec3, die: boolean, aimed = true) {
    const world = createWorld()
    const center = new Vec3(1.86, bucketHeight, -1.47)
    const target = goal(rimRadius, bucketHeight)
    target.position.set(center.x, 0, center.z)
    world.addBody(target)
    const h = dieSide / 2
    const b = new Body({
      shape: die ? new Box(new Vec3(h, h, h)) : new Sphere(ballRadius),
      position,
      mass: 0.65,
      linearDamping: airDamping,
      angularDamping: 0.43,
    })
    world.addBody(b)
    const { velocity } = aimedVelocity(position, center, bucketHeight)
    if (!aimed) velocity.set(0, 0, -5)
    b.velocity.copy(velocity)
    b.angularVelocity.set(velocity.z * 0.63, velocity.x * 0.54, -velocity.x * 0.6)
    b.addEventListener('collide', () => {
      if (b.velocity.y <= 0) b.linearDamping = 0.25
    })
    for (let i = 0; i < 200; i++) {
      world.step(1 / 120)
      const v = b.position
      if (Math.hypot(v.x - center.x, v.z - center.z) < 0.98 && v.y < bucketHeight && b.velocity.y < 0)
        return true
    }
    return false
  }
  it.each([
    [0, 0.85, 2.21],
    [-2.32, 0.74, 1.67],
    [2.32, 0.44, 1.67],
    [0, 1.9, 0.91],
    [1.8, 2.42, 2.21],
    [0, 3.2, 0.91],
  ])('clears the rim from %s,%s,%s', (x, y, z) => {
    for (const die of [true, false]) expect(trial(new Vec3(x, y, z), die)).toBe(true)
  })
  it('blocks a low shot from the side', () => {
    expect(trial(new Vec3(1.86, 0.65, 2.21), false, false)).toBe(false)
  })
})
