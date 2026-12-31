import { expect, test } from 'vitest'
import { Quality } from '../src/render/quality'

/** Simulate a display: `cost` returns the milliseconds of work per level. */
function play(q: Quality, seconds: number, cost: (level: number) => number, cap = 1000 / 60) {
  const levels = new Set<number>()
  for (let t = 0; t < seconds * 1000; ) {
    const dt = Math.ceil(cost(q.level) / cap - 1e-6) * cap
    t += dt
    q.sample(dt)
    levels.add(q.level)
  }
  return levels
}

test('a fast phone never leaves full quality, even with a hitch on every impact', () => {
  const q = new Quality()
  for (let i = 0; i < 3000; i++) q.sample(i % 90 === 0 ? 70 : 16.7)
  expect(q.level).toBe(0)
})

test('30 to 45 fps lowers the resolution until the display keeps up', () => {
  // The previous rule needed frames slower than 22 fps to react at all.
  const pixels = [1, 0.64, 0.4, 0.25]
  const q = new Quality()
  play(q, 6, (level) => 4 + 21 * pixels[level])
  expect(q.level).toBe(2)
  const older = new Quality()
  play(older, 8, (level) => 5 + 44 * pixels[level])
  expect(older.level).toBe(3)
})

test('a 30 fps cap or a slow processor does not cost sharpness', () => {
  const q = new Quality()
  play(q, 14, () => 12, 1000 / 30)
  expect(q.level).toBe(0)
  // It stays there instead of probing over and over again.
  expect(play(q, 15, () => 12, 1000 / 30)).toEqual(new Set([0]))
})

test('quality returns after a hot phase, and backs off if that was too early', () => {
  const q = new Quality(3)
  play(q, 40, () => 9)
  expect(q.level).toBe(0)
  const limited = new Quality(2)
  let changes = 0,
    last = limited.level
  for (let t = 0; t < 120_000; ) {
    const dt = limited.level < 2 ? 33.4 : 16.7
    t += dt
    limited.sample(dt)
    if (limited.level !== last) changes++
    last = limited.level
  }
  expect(changes).toBeLessThan(12)
})

test('sustained single-digit frame rates do not have to fill a 30-frame window', () => {
  const q = new Quality()
  for (const ms of [180, 16, 185, 120, 230]) q.sample(ms)
  expect(q.level).toBe(1)
})

test('a stored level is validated', () => {
  expect(new Quality(NaN).level).toBe(0)
  expect(new Quality(9).level).toBe(3)
})

test('a phone that needs a third of a second per frame is relieved, a hidden tab changes nothing', () => {
  const slow = new Quality()
  for (let i = 0; i < 40; i++) slow.sample(340)
  expect(slow.level).toBe(3)
  const hidden = new Quality()
  for (let i = 0; i < 20; i++) {
    hidden.sample(5000)
    for (let j = 0; j < 40; j++) hidden.sample(16.7)
  }
  expect(hidden.level).toBe(0)
})
