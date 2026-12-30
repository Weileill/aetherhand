import { expect, test } from 'vitest'
import { GestureEngine, type Finger } from '../src/gesture'
import type { RawHand } from '../src/types'

type Input = {
  x?: number
  y?: number
  size?: number
  fingers?: number
  gap?: number
  side?: RawHand['side']
  mirror?: boolean
  confidence?: number
}

// Position the projected index tip at (x, y). Model coordinates remain
// independent of the display crop, mirror transform and hand size.
class Replay {
  engine = new GestureEngine()
  time = 0
  width = 960
  height = 720

  hand({
    x = 420,
    y = 330,
    size = 80,
    fingers = 1,
    gap,
    side = 'right',
    mirror = false,
    confidence = 0.96,
  }: Input = {}): RawHand {
    const joints = [
      [0, 0, 0],
      [0.28, -0.23, 0],
      [0.42, -0.42, -0.12],
      [0.56, -0.65, -0.18],
      [0.65, -0.85, -0.2],
    ]
    for (let i = 0; i < 4; i++) {
      const a = (1 - i) * 0.24
      const b = [-0.96, -1, -0.87, -0.78][i]
      joints.push([a, b, 0])
      if (i < fingers) {
        joints.push([a, b - 0.34, 0], [a, b - 0.57, 0], [a, b - 0.84, 0])
      } else {
        joints.push([a, b - 0.18, -0.22], [a, b - 0.03, -0.35], [a, b + 0.1, -0.17])
      }
    }
    if (gap !== undefined) joints[4] = [joints[8][0] + gap, joints[8][1], 0]
    const image = joints.flatMap(([u, v, z]) => [
      (x + (u - joints[8][0]) * size * (mirror ? -1 : 1)) / this.width,
      (y + (v - joints[8][1]) * size) / this.height,
      (z * size) / this.width,
    ])
    return {
      image: Float32Array.from(image),
      world: Float32Array.from(joints.flat(), (n) => n * 0.09),
      confidence,
      side,
    }
  }

  step(hands: RawHand[], dt = 33) {
    this.time += dt
    return this.engine.update(hands, this.time, this.width, this.height)
  }

  frame(input?: Input, dt?: number) {
    return this.step([this.hand(input)], dt)
  }

  sweep(dx: number, dy: number, options: Input = {}, dt = 33) {
    const events: Finger['action'][] = []
    for (let i = 0; i <= 7; i++) {
      const x = (options.x ?? 420) + dx * i
      const y = (options.y ?? 330) + dy * i
      const { action } = this.frame({ ...options, x, y }, dt)
      if (action) events.push(action)
    }
    return events
  }
}

test('pointer uses the index tip in CSS coordinates, including portrait crops and mirrored images', () => {
  const r = new Replay()
  r.width = 390
  r.height = 844
  const finger = r.frame({ x: 74, y: 762, size: 120, mirror: true })
  expect(finger.point?.x).toBeCloseTo(74, 3)
  expect(finger.point?.y).toBeCloseTo(762, 3)
  expect(finger.pointing).toBe(true)
  expect(finger.action).toBeNull()
})

test('the cursor damps jitter without replacing a bent index with the palm or thumb', () => {
  const r = new Replay()
  r.frame()
  const jitter = r.frame({ x: 423 }).point!
  expect(jitter.x).toBeGreaterThan(420)
  expect(jitter.x).toBeLessThan(422)
  const drag = r.frame({ x: 505, gap: 0.15 }).point!
  expect(drag.x).toBeGreaterThan(498)
  expect(drag.y).toBeCloseTo(330, 3)
  r.engine.reset()
  const bent = r.frame({ fingers: 0, x: 270 })
  expect(bent.pointing).toBe(false)
  expect(bent.point?.x).toBeCloseTo(270, 3)
})

test.each([35, 85, 175])('pinch hysteresis emits exactly one press and release at palm size %i', (size) => {
  const r = new Replay()
  const states = [0.65, 0.31, 0.2, 0.28, 0.14, 0.38, 0.43, 0.33, 0.9].map((gap) => r.frame({ gap, size }))
  expect(states.map((s) => s.action).filter(Boolean)).toEqual(['down', 'up'])
  expect(states.map((s) => s.pinched)).toEqual([false, false, true, true, true, true, false, false, false])
  expect(states[2].pointing).toBe(false)
})

test('a thumb and index overlapping in projection remain separate at different depths', () => {
  const r = new Replay()
  const hand = r.hand({ gap: 0.01 })
  hand.world[14] = -0.046
  expect(r.step([hand]).pinched).toBe(false)
})

test('a short dropout freezes the drag without manufacturing points or releases', () => {
  const r = new Replay()
  r.frame({ gap: 0.15 })
  const drag = r.frame({ x: 452, gap: 0.18 })
  const stale = r.step([], 70)
  expect(stale).toMatchObject({ point: drag.point, pinched: true, action: null })
  expect(r.frame({ gap: 0.32 }).pinched).toBe(true)
  expect(r.frame().action).toBe('up')
})

test('tracking loss cancels once, never throws, and does not grab again until opened', () => {
  const r = new Replay()
  expect(r.frame({ gap: 0.1 }).action).toBe('down')
  expect(r.step([], 121)).toEqual({ point: null, pinched: false, pointing: false, action: 'cancel' })
  expect(r.step([]).action).toBeNull()
  expect(r.frame({ gap: 0.12 })).toMatchObject({ pinched: false, action: null })
  expect(r.frame().action).toBeNull()
  expect(r.frame({ gap: 0.18 }).action).toBe('down')
  r.engine.reset()
  expect(r.step([]).action).toBeNull()
})

test('invalid and low-confidence hands cannot press or release', () => {
  const r = new Replay()
  const invalid = r.hand({ gap: 0.1 })
  invalid.image[24] = NaN
  const malformed = r.hand({ gap: 0.1 })
  malformed.world.fill(0)
  expect(r.step([invalid, malformed, r.hand({ gap: 0.1, confidence: 0.49 })]).point).toBeNull()
  r.frame({ gap: 0.1 })
  expect(r.frame({ confidence: 0.4 }, 70).pinched).toBe(true)
  expect(r.frame({ confidence: 0.4 }, 70).action).toBe('cancel')
})

test('detection order and temporary side labels never transfer a grab to a nearby hand', () => {
  const r = new Replay()
  const primary = r.hand({ gap: 0.1 })
  const other = r.hand({ x: 500, side: 'left' })
  r.step([primary])
  for (let i = 0; i < 8; i++) r.step([other, primary])
  const flipped = r.step([{ ...primary, side: 'left' }, other])
  expect(flipped.pinched).toBe(true)
  expect(flipped.point?.x).toBeCloseTo(420, 2)
  expect(r.step([other]).action).toBeNull()
  expect(r.step([other], 100).action).toBe('cancel')
  expect(r.step([other]).point?.x).toBeCloseTo(500, 2)
})

test('a pause in delivery cancels an old drag, but slow continuous samples stay connected', () => {
  const r = new Replay()
  r.frame({ gap: 0.16 })
  expect(r.frame({ gap: 0.3 }, 150).pinched).toBe(true)
  expect(r.frame({}, 350).action).toBe('cancel')
})

test('a short upward index stroke opens the menu without a preparatory hold', () => {
  const r = new Replay()
  expect(r.sweep(4, -14)).toEqual(['menu'])
  r.engine.reset()
  r.width = 390
  r.height = 844
  expect(r.sweep(-2, -15, { x: 230, size: 45, mirror: true }, 60)).toEqual(['menu'])
})

test('one continuous upward stroke fires once, then a new stroke can open the menu again', () => {
  const r = new Replay()
  const events = Array.from({ length: 33 }, (_, i) => r.frame({ y: 600 - i * 15, size: 48 }).action)
  expect(events.filter(Boolean)).toEqual(['menu'])
  for (let i = 0; i < 14; i++) r.frame({ y: 120 + 15 * i, size: 48 })
  expect(r.sweep(0, -16, { size: 48 })).toEqual(['menu'])
})

test.each([0, 2, 4])('upward movement with %i extended fingers is not an index swipe', (fingers) => {
  expect(new Replay().sweep(0, -18, { fingers })).toEqual([])
})

test('horizontal, downward, strongly diagonal and slow movement cannot open a menu', () => {
  for (const [dx, dy] of [
    [25, 0],
    [0, 20],
    [15, -14],
    [0, -3],
  ]) {
    expect(new Replay().sweep(dx, dy)).toEqual([])
  }
})

test('a single tracking jump or gap cannot be confused with an upward stroke', () => {
  const r = new Replay()
  r.frame({ y: 440 })
  expect(r.sweep(0, 0, { y: 340 })).toEqual([])
  r.frame({ y: 310 })
  r.step([])
  expect(r.sweep(0, 0, { y: 240 })).toEqual([])
})

test('dragging and the upward flick of a release cannot open the menu', () => {
  const r = new Replay()
  expect(r.sweep(0, -12, { y: 540, gap: 0.13 })).toEqual(['down'])
  expect(r.sweep(0, -24, { y: 456 })).toEqual(['up'])
  for (let i = 0; i < 12; i++) r.frame({ y: 288 })
  expect(r.sweep(0, -17, { y: 288 })).toEqual(['menu'])
})
