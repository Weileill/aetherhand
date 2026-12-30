import { expect, test } from 'vitest'
import { cover } from '../src/render/layout'
import { atDepth, flight, grip, projection, solve, toScreen, toSensor } from '../src/game/flight'

const view = projection(1280, 800, cover(1280, 800, 1280, 720))
const tip = { x: 580, y: 515, palm: 121, time: 120 }
test.each([
  [390, 844],
  [844, 390],
  [1024, 768],
])('a tracked patch stays aligned after cover crop (%d × %d)', (width, height) => {
  const crop = cover(width, height, 1280, 720)
  const p = { x: width * 0.34, y: height * 0.15 }
  for (const mirror of [true, false]) {
    const point = toScreen(toSensor(p, crop, mirror), crop, mirror)
    expect(point.x).toBeCloseTo(p.x)
    expect(point.y).toBeCloseTo(p.y)
  }
})
test('a larger palm reduces apparent depth, rubbing increases size, and the grip follows the knuckles', () => {
  const base = grip(tip, view, 0)
  const close = grip({ ...tip, palm: 195 }, view, 0)
  const rub = grip({ ...tip, outward: { x: 1, y: 0 } }, view, 1)
  expect(close.place.z).toBeGreaterThan(base.place.z)
  expect(rub.size).toBeGreaterThan(base.size)
  expect(rub.place.x).toBeGreaterThan(base.place.x)
})
test('velocity and hand recession affect the aim and range, stale motion expires', () => {
  const held = solve([tip], view, 0.1, 120)
  const release = solve([{ ...tip, x: 310, time: 0 }, tip], view, 0.1, 120)
  const forward = solve([{ ...tip, palm: 170, time: 0 }, tip], view, 0.1, 120)
  expect(release.aim.x).toBeGreaterThan(held.aim.x)
  expect(release.duration).toBeLessThan(held.duration)
  expect(forward.depth).toBeGreaterThan(held.depth)
  expect(solve([{ ...tip, x: 820, time: 0 }, tip], view, 0.1, 530)).toEqual(held)
})
test('the arc starts on the finger, rises above a straight shot and reaches the moving patch', () => {
  const start = grip(tip, view, 0.5).place
  const { aim, depth, duration } = solve([tip], view, 0.5, 150)
  const end = atDepth(aim, depth, view)
  expect(flight(start, end, 0, duration)).toEqual(start)
  const mid = flight(start, end, duration * 0.5, duration)
  expect(mid.y).toBeGreaterThan((start.y + end.y) * 0.5)
  expect(start.z).toBeGreaterThan(mid.z)
  const tracked = atDepth({ ...aim, x: aim.x + 32 }, depth, view)
  const actual = flight(start, tracked, duration, duration)
  expect(actual.x).toBeCloseTo(tracked.x)
  expect(actual.y).toBeCloseTo(tracked.y)
  expect(actual.z).toBeCloseTo(tracked.z)
})
