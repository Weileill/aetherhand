import { expect, test } from 'vitest'
import { GestureEngine, type GestureState } from '../src/gesture'
import { fitCircle, recognizeRune } from '../src/gesture/stroke'
import { HandTracker } from '../src/hand'
import { spells, validateTriggers } from '../src/spell'
import type { RawHand } from '../src/types'

const W = 1080,
  H = 720
type Shape = 'point' | 'blade' | 'fist' | 'thumbUp' | 'claw' | 'open' | 'chop' | 'pinch'

// An articulated, right-facing camera fixture in palm units. No images
// or manually assigned classification flags are used in the replay.
function hand(shape: Shape, x = W / 2, y = H / 2, size = 80): RawHand {
  const points = [
    [0, 0, 0],
    [0.3, -0.2, -0.05],
    [0.54, -0.4, -0.1],
    [0.74, -0.61, -0.11],
    [1, -0.78, -0.12],
  ]
  if (shape === 'chop') points[4] = [0.54, -0.91, -0.07]
  if (shape === 'fist') points[4] = [0.08, -0.98, -0.35]
  if (shape === 'thumbUp') {
    points[3] = [0.55, -0.99, -0.15]
    points[4] = [0.59, -1.62, -0.18]
  }
  const count = shape === 'point' ? 1 : shape === 'blade' ? 2 : ['fist', 'thumbUp'].includes(shape) ? 0 : 4
  for (let i = 0; i < 4; i++) {
    const a = 0.22 * (1 - i),
      b = [-0.92, -1, -0.94, -0.81][i]
    const spread = shape === 'open' || shape === 'pinch' ? (1.5 - i) * 0.16 : 0
    points.push([a, b, 0])
    if (shape === 'claw') {
      points.push([a, b - 0.33, -0.12], [a, b - 0.39, -0.32], [a, b - 0.4, -0.55])
    } else if (i < count) {
      points.push([a + spread / 2, b - 0.36, 0], [a + 0.8 * spread, b - 0.6, 0], [a + spread, b - 0.86, 0])
    } else {
      points.push([a, b - 0.22, -0.23], [a, b - 0.06, -0.37], [a, b + 0.11, -0.15])
    }
  }
  if (shape === 'pinch') points[4] = [points[8][0] + 0.13, points[8][1], 0]
  return {
    image: Float32Array.from(
      points.flatMap(([u, v, z]) => [(x + u * size) / W, (y + v * size) / H, (z * size) / W]),
    ),
    world: Float32Array.from(points.flat(), (n) => n * 0.09),
    side: 'right',
    confidence: 0.98,
  }
}

class Replay {
  engine = new GestureEngine()
  time = 0
  menu = false
  step(hands: RawHand[], dt = 33) {
    this.time += dt
    return this.engine.update(hands, this.time, W, H, this.menu)
  }
  hold(shape: Shape, n: number) {
    let state!: GestureState
    for (let i = 0; i < n; i++) state = this.step([hand(shape)])
    return state
  }
  swipe(shape: Shape, dx: number, dy: number) {
    const states = []
    for (let i = 0; i <= 7; i++) states.push(this.step([hand(shape, W / 2 + i * dx, H / 2 + i * dy)]))
    return states.flatMap((s) => s.events)
  }
}

test('duplicate triggers are rejected even when the spell names differ', () => {
  expect(() => validateTriggers({ ...spells, duplicate: spells.shield })).toThrow()
})

test.each(['point', 'blade', 'fist', 'thumbUp', 'claw', 'open', 'chop', 'pinch'] as const)(
  'identifies %s from 3D joints independently of image scale',
  (shape) => {
    for (const size of [35, 135]) {
      const state = new Replay().step([hand(shape, 380, 400, size)])
      expect(state.pose).toBe(shape)
      expect(state.palmSize).toBeCloseTo(size, 3)
      expect(state.points).toHaveLength(21)
    }
  },
)

test('a tracked hand survives reversed detection order, a side glitch and a short loss', () => {
  const tracker = new HandTracker()
  const right = hand('point', 220),
    other = hand('fist', 800)
  const first = tracker.update([right], 10, W, H)!
  const next = tracker.update([other, { ...right, side: 'left' }], 43, W, H)!
  expect(next.id).toBe(first.id)
  expect(next.pose).toBe('point')
  expect(tracker.update([other], 100, W, H)?.predicted).toBe(true)
  expect(tracker.update([other], 180, W, H)?.id).not.toBe(first.id)
})

test('a nearby second hand cannot take an active spell during a short occlusion', () => {
  const replay = new Replay()
  replay.hold('open', 12)
  const other = { ...hand('fist', W / 2 + 75), side: 'left' as const }
  replay.step([other, hand('open')])
  const hidden = replay.step([other])
  expect(hidden.pose).toBe('open')
  expect(hidden.active).toBe('shield')
  const back = replay.step([hand('open'), other])
  expect(back.pose).toBe('open')
  expect(back.active).toBe('shield')
})

test('a low inference rate can still arm a gesture without extrapolating stale points', () => {
  const replay = new Replay()
  replay.step([hand('open')], 150)
  replay.step([hand('open')], 150)
  expect(replay.step([hand('open')], 150).active).toBe('shield')
  expect(replay.step([], 150).points).toHaveLength(0)
})

test('only a rapid burst starts lightning, which stays active instead of opening a shield', () => {
  const replay = new Replay()
  replay.hold('fist', 6)
  expect(replay.hold('open', 1).active).toBe('lightning')
  expect(replay.hold('open', 20).active).toBe('lightning')
  replay.engine.reset()
  replay.hold('fist', 6)
  replay.hold('claw', 7)
  expect(replay.hold('open', 1).active).toBeNull()
  expect(replay.hold('open', 10).active).toBe('shield')
})

test('back of the hand, off-camera, uncertain, moving and malformed hands cannot arm a shield', () => {
  const invalid = hand('open')
  invalid.image[31] = NaN
  const replay = new Replay()
  for (let i = 0; i < 60; i++) {
    expect(replay.step([{ ...hand('open'), side: 'left' }]).active).toBeNull()
  }
  for (let i = 0; i < 60; i++) {
    expect(
      replay
        .step([{ ...hand('open'), confidence: 0.3 }, hand('open', -80), invalid])
        .events.filter((event) => event.type !== 'clear'),
    ).toHaveLength(0)
  }
  for (let i = 0; i < 60; i++) {
    const state = replay.step([hand('open', 520 + Math.sin(i / 4) * 125)])
    expect(state.active).toBeNull()
    expect(state.events).toHaveLength(0)
  }
})

test('a single lateral cut uses screen geometry, rejects slow and finger-first swipes', () => {
  const replay = new Replay()
  expect(replay.swipe('chop', 3, 0)).toHaveLength(0)
  expect(replay.swipe('chop', 0, 23)).toHaveLength(0)
  replay.engine.reset()
  const events = replay.swipe('chop', 34, -10)
  expect(events).toHaveLength(1)
  const [cut] = events
  expect(cut.type).toBe('cut')
  if (cut.type === 'cut') {
    expect(cut.to.x).toBeGreaterThan(cut.from.x)
    expect(cut.to.y).toBeLessThan(cut.from.y)
  }
})

test('a shield can turn directly into a cut without losing the first swipe', () => {
  const replay = new Replay()
  expect(replay.hold('open', 14).active).toBe('shield')
  expect(replay.swipe('chop', -32, 8).map((event) => event.type)).toEqual(['cut'])
})

test('a moving blade does not open the menu without first pausing', () => {
  const replay = new Replay()
  expect(replay.swipe('blade', 0, 24)).toHaveLength(0)
})

test('the air menu requires a held blade, takes one pinch and suppresses other spells', () => {
  const replay = new Replay()
  replay.hold('blade', 7)
  expect(replay.swipe('blade', 0, 25)).toEqual([{ type: 'menu' }])
  replay.menu = true
  const events = Array.from({ length: 16 }, () => replay.step([hand('pinch')])).flatMap((s) => s.events)
  expect(events).toEqual([{ type: 'confirm' }])
  expect(replay.hold('claw', 18).active).toBeNull()
  expect(replay.swipe('chop', 31, 0)).toEqual([{ type: 'close' }])
})

test('orb charge can end with a crush or a growing open palm', () => {
  const replay = new Replay()
  expect(replay.hold('claw', 8).active).toBeNull()
  expect(replay.hold('claw', 6).active).toBe('orb')
  expect(replay.hold('claw', 52).power).toBe(1)
  expect(replay.hold('fist', 1).events[0]).toMatchObject({
    type: 'release',
    spell: 'orb',
    mode: 'crush',
    power: 1,
  })
  expect(replay.hold('open', 1).active).toBeNull()
  replay.engine.reset()
  replay.hold('claw', 16)
  const release = replay.step([hand('open', 540, 360, 112)])
  expect(release.events[0]).toMatchObject({ type: 'release', spell: 'orb', mode: 'push' })
})

test('a short occlusion retains a spell, removing hands ends it then clears once', () => {
  const replay = new Replay()
  replay.hold('open', 13)
  expect(replay.step([], 110).active).toBe('shield')
  expect(replay.step([], 40).active).toBeNull()
  expect(replay.step([], 1350).events).toEqual([{ type: 'clear' }])
  expect(replay.step([], 1500).events).toHaveLength(0)
})

test('thumb up must stay still and must be lowered before another recording', () => {
  const replay = new Replay()
  const events = Array.from({ length: 130 }, () => replay.step([hand('thumbUp')])).flatMap((s) => s.events)
  expect(events).toEqual([{ type: 'record' }])
  replay.hold('fist', 11)
  replay.hold('thumbUp', 31)
  expect(replay.hold('thumbUp', 1).events).toEqual([{ type: 'record' }])
})

function path(vertices: number[][]) {
  return vertices.slice(1).flatMap(([x, y], edge) =>
    Array.from({ length: 8 }, (_, i) => ({
      x: vertices[edge][0] + ((x - vertices[edge][0]) * (i + 1)) / 8,
      y: vertices[edge][1] + ((y - vertices[edge][1]) * (i + 1)) / 8,
    })),
  )
}

test('runes tolerate direction and mirroring but reject unrelated strokes and tiny loops', () => {
  const bolt = path([
    [40, -100],
    [-55, 0],
    [55, 0],
    [-40, 100],
  ])
  const star = path([
    [0, -100],
    [60, 82],
    [-95, -31],
    [95, -31],
    [-60, 82],
    [0, -100],
  ])
  expect(recognizeRune(star, 120)).toBe('star')
  expect(recognizeRune([{ x: -68, y: 23 }, { x: -43, y: -53 }, ...star], 120)).toBe('star')
  expect(
    recognizeRune(
      bolt.reverse().map(({ x, y }) => ({ x: -x, y })),
      120,
    ),
  ).toBe('bolt')
  expect(
    recognizeRune(
      path([
        [80, 0],
        [-56, -76],
        [-56, 76],
        [80, 0],
      ]),
      120,
    ),
  ).toBe('triangle')
  const loop = Array.from({ length: 33 }, (_, i) => ({
    x: 90 * Math.cos((i * Math.PI) / 16),
    y: 90 * Math.sin((i * Math.PI) / 16),
  }))
  expect(recognizeRune(loop, 100)).toBeNull()
  expect(
    recognizeRune(
      path([
        [10, 20],
        [60, 80],
        [60, 20],
      ]),
      100,
    ),
  ).toBeNull()
  expect(
    fitCircle(
      path([
        [0, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ]),
      80,
    ),
  ).toBeNull()
})

test('draw a circle, add a triangle then a bolt, then push to release all three layers', () => {
  const replay = new Replay()
  function draw(x: number, y: number) {
    return replay.step([hand('point', 540 + x, 430 + y)])
  }
  for (let i = 0; i <= 36; i++) draw(112 * Math.cos((i * Math.PI) / 18), 112 * Math.sin((i * Math.PI) / 18))
  let state = draw(112, 0)
  expect(state.active).toBe('sigil')
  expect(state.radius).toBeGreaterThan(100)
  expect(state.layers).toBe(1)
  for (let i = 0; i < 8; i++) draw(0, -65)
  for (const { x, y } of path([
    [0, -65],
    [65, 52],
    [-65, 52],
    [0, -65],
  ]))
    draw(x, y)
  for (let i = 0; i < 10; i++) state = draw(0, -65)
  expect(state.layers).toBe(2)
  for (const { x, y } of path([
    [34, -72],
    [-42, 0],
    [42, 0],
    [-34, 72],
  ]))
    draw(x, y)
  for (let i = 0; i < 10; i++) state = draw(-34, 72)
  expect(state.layers).toBe(3)
  expect(state.power).toBe(1)
  const release = replay.step([hand('open', 506, 502, 124)])
  expect(release.events[0]).toMatchObject({ type: 'release', spell: 'sigil', mode: 'push', layers: 3 })
})
