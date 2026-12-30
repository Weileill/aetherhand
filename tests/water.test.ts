import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { CLEAR, Fluid, Runoff, SPENT, SPRAY } from '../src/models/fluid'

const start = new Vector3(-0.045, -0.061, -0.38)
const goal = new Vector3(0.075, 0.04, -1.64)
const wall = new Vector3(0, 0, 1)
const floor = new Vector3(0, 1, 0)

function volume(film: Runoff) {
  return film.height.reduce((sum, x) => sum + x, 0) * film.dx ** 2
}

function scoop() {
  const water = new Fluid()
  water.hold(start, 0.16, 1, 1 / 60)
  water.release(start, goal, 0.4, wall)
  return water
}

function airborne(water: Fluid) {
  return water.nodes.reduce((sum, q) => (q.phase === SPENT ? sum : sum + q.mass), 0)
}

describe('scooped water', () => {
  it('retains the scoop below a downward-facing camera until it reaches the floor', () => {
    const water = new Fluid()
    const palm = new Vector3(0, -0.4, 0.18)
    for (let i = 0; i < 30; i++) water.hold(palm, 0.15, 1, 1 / 60, true)
    water.release(palm, new Vector3(0, -1.6, -0.05), 0.4, floor)
    const mass = airborne(water)
    expect(mass).toBeGreaterThan(0)
    water.advance(1 / 120)
    expect(airborne(water)).toBeCloseTo(mass, 6)
    water.advance(0.7)
    expect(volume(water.wet)).toBeGreaterThan(0)
  })

  it('leans against palm acceleration and settles after the hand stops', () => {
    const moving = new Fluid(),
      resting = new Fluid()
    const right = start.clone()
    const height = (water: Fluid, u: number) => {
      const center = new Vector3()
      const half = water.column(center, u, 0)
      return center.y + water.palmNormal.y * half
    }
    const slope = (water: Fluid) => height(water, 0.7) - height(water, -0.7)
    moving.hold(start, 0.16, 1, 1 / 60)
    resting.hold(start, 0.16, 1, 1 / 60)
    function advance(steps: number, accelerate = false) {
      for (let i = 0; i < steps; i++) {
        if (accelerate) right.x = start.x + 0.001 * (i + 1) ** 2
        moving.hold(right, 0.16, 1, 1 / 60)
        resting.hold(start, 0.16, 1, 1 / 60)
      }
      return slope(moving) - slope(resting)
    }
    expect(advance(5, true)).toBeLessThan(-0.001)
    expect(Math.abs(advance(150))).toBeLessThan(0.0001)
  })

  it('preserves the ballistic center of mass as the sheet stretches and sheds drops', () => {
    const water = scoop()
    water.advance(0.2)
    const center = new Vector3()
    for (const parcel of water.nodes) center.addScaledVector(parcel, parcel.mass)
    center.divideScalar(airborne(water))
    const expected = start.clone().lerp(goal, 0.5)
    expected.y += (9.81 * 0.4 ** 2) / 8
    expect(center.distanceTo(expected)).toBeLessThan(1e-6)
    expect(water.links.some((edge) => edge.broken)).toBe(true)
    expect(water.links.some((edge) => !edge.broken)).toBe(true)
  })

  it('splits mass between the wall and the spray without creating water', () => {
    const water = scoop()
    const initial = airborne(water)
    water.advance(0.4)
    expect(water.nodes.some((p) => p.phase === CLEAR)).toBe(true)
    expect(water.nodes.some((p) => p.phase === SPRAY)).toBe(true)
    expect(volume(water.wet)).toBeGreaterThan(0)
    expect(airborne(water) + volume(water.wet) * 1000).toBeCloseTo(initial, 5)
  })

  it('drains on a vertical wall while a level surface retains the center of mass', () => {
    function spread(normal: Vector3) {
      const film = new Runoff()
      film.init(goal, normal)
      film.deposit(film.center, 0.000012, new Vector3())
      for (let i = 0; i < 45; i++) film.step(1 / 120)
      const y = film.height.reduce(
        (sum, h, i) => sum + h * (Math.floor(i / film.width) - (film.rows - 1) / 2) * film.dx,
        0,
      )
      expect(volume(film)).toBeCloseTo(0.000012, 9)
      return (y * film.dx ** 2) / volume(film)
    }
    expect(spread(wall)).toBeLessThan(-0.055)
    expect(spread(floor)).toBeCloseTo(0, 2)
  })

  it('produces the same splash when rendering skips frames', () => {
    const fast = scoop(),
      slow = scoop()
    for (let i = 1; i <= 36; i++) fast.advance(i / 60)
    slow.advance(0.6)
    expect(airborne(fast)).toBeCloseTo(airborne(slow), 9)
    expect(volume(fast.wet)).toBeCloseTo(volume(slow.wet), 10)
  })
})
