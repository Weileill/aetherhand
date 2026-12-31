import { expect, test } from 'vitest'
import { GestureEngine, type Finger } from '../src/gesture'
import { PalmMenu } from '../src/gesture/palm'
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
  private wheel = new PalmMenu()
  time = 0
  width = 960
  height = 720
  mode: 'throw' | 'tool' | 'make' = 'tool'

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
    // None of the gestures in this file may ever call the palm menu.
    this.wheel.update(hands[0], this.time, this.width, this.height, true)
    if (this.wheel.busy) throw new Error('palm menu mistook another gesture')
    return this.engine.update(hands, this.time, this.width, this.height, this.mode)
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

test('the grip follows the thumb/index midpoint while the cursor stays on the index', () => {
  for (const mirror of [false, true]) {
    const r = new Replay()
    const finger = r.frame({ x: 410, y: 360, gap: 0.2, size: 100, mirror })
    expect(finger.action).toBe('down')
    expect(finger.point?.x).toBeCloseTo(410, 3)
    expect(finger.grip?.x).toBeCloseTo(mirror ? 400 : 420, 3)
    expect(finger.grip?.y).toBeCloseTo(360, 3)
    expect(r.step([], 65).grip).toEqual(finger.grip)
    const release = r.frame({ gap: 0.8 })
    expect(release.action).toBe('up')
    expect(release.grip).toBeDefined()
  }
})

test('sculpting survives a stray opening and a missed hand, then ends once on sustained release', () => {
  const r = new Replay()
  r.mode = 'make'
  const pinch = { gap: 0.16 }
  expect(r.frame(pinch).action).toBeNull()
  expect(r.frame(pinch).action).toBe('down')
  expect(r.frame({ gap: 0.9 })).toMatchObject({ pinched: true, stale: true, action: null })
  expect(r.frame(pinch).stale).toBeFalsy()
  expect(r.step([], 155)).toMatchObject({ pinched: true, stale: true, action: null })
  expect(r.frame(pinch)).toMatchObject({ pinched: true, action: null })
  const releases = Array.from({ length: 6 }, () => r.frame({ gap: 0.92 }).action)
  expect(releases.filter(Boolean)).toEqual(['up'])
})

test('a sustained, side-on grip can draw without retriggering as the fingertips jitter', () => {
  const r = new Replay()
  r.mode = 'make'
  const frames = [
    0.8, 0.51, 0.89, 0.53, 0.47, 0.5, 0.48, 0.56, 0.58, 0.62, 0.51, 0.82, 0.79, 0.84, 0.83, 0.8,
  ].map((gap) => r.frame({ gap }))
  expect(frames.map((f) => f.action).filter(Boolean)).toEqual(['down', 'up'])
  expect(frames[6].action).toBe('down')
  expect(frames[10].pinched).toBe(true)
  const behind = r.hand({ gap: 0.05 })
  behind.world[14] = -0.043
  for (let i = 0; i < 6; i++) expect(r.step([behind]).pinched).toBe(false)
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

test('a delayed frame needs the same wrist and a clear grip or release', () => {
  const held = () => {
    const r = new Replay()
    r.mode = 'throw'
    expect(r.frame({ gap: 0.15 }).action).toBe('down')
    return r
  }
  const open = { x: 422, gap: 0.85 }
  expect(held().frame({ x: 422, gap: 0.15 }, 325).pinched).toBe(true)
  expect(held().frame(open, 310).action).toBe('up')
  expect(held().frame({ ...open, x: 590 }, 310).action).toBe('cancel')
  expect(held().frame({ ...open, side: 'left' }, 310).action).toBe('cancel')
  expect(held().frame(open, 445).action).toBe('cancel')
  const lost = held()
  lost.step([], 60)
  expect(lost.frame(open, 250).action).toBe('cancel')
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

test('a relaxed grip must persist and visibly open before releasing', () => {
  const r = new Replay()
  r.mode = 'throw'
  const gaps = [0.9, 0.45, 0.82, 0.53, 0.51, 0.5, 0.48, 0.38, 0.59, 0.61, 0.74]
  const frames = gaps.map((gap) => r.frame({ gap }))
  expect(frames.map((f) => f.action).filter(Boolean)).toEqual(['down', 'up'])
  expect(frames[5].pinched).toBe(false)
  expect(frames[6].pinched).toBe(true)
  expect(frames[9].pinched).toBe(true)
  expect(frames[10].pinched).toBe(false)
})

test('tools accept a deliberate squeeze but not an incidental stationary gap', () => {
  const r = new Replay()
  for (let i = 0; i < 12; i++) expect(r.frame({ gap: 0.46 }).action).toBeNull()
  const frames = [0.92, 0.73, 0.55, 0.52, 0.49, 0.47, 0.77].map((gap) => r.frame({ gap }))
  expect(frames.map((f) => f.action).filter(Boolean)).toEqual(['down', 'up'])
})

test('a folded fist, open hand, or thumb far behind the index cannot start a relaxed grip', () => {
  const r = new Replay()
  r.mode = 'throw'
  for (const fingers of [0, 4]) {
    for (let i = 0; i < 12; i++) expect(r.frame({ fingers, gap: 0.43 }).pinched).toBe(false)
  }
  for (let i = 0; i < 12; i++) {
    const hand = r.hand({ gap: 0.06 })
    hand.world[14] = -0.043
    expect(r.step([hand]).pinched).toBe(false)
  }
})

test('a grip at the display edge survives brief occlusion and cancels safely after a longer loss', () => {
  const r = new Replay()
  r.mode = 'throw'
  const hand = r.hand({ x: 950, y: 635, size: 135, gap: 0.15 })
  const grab = r.step([hand])
  expect(grab.action).toBe('down')
  expect(r.step([], 135)).toMatchObject({ pinched: true, action: null, grip: grab.grip })
  expect(r.step([hand], 30).action).toBeNull()
  expect(r.step([], 210).action).toBe('cancel')
  for (let i = 0; i < 8; i++) expect(r.frame({ gap: 0.48 }).action).toBeNull()
  const recovered = Array.from({ length: 10 }, () => r.frame({ gap: 0.48 }).action).filter(Boolean)
  expect(recovered).toEqual(['down'])
  expect(r.frame({ gap: 0.85 }).action).toBe('up')
})

test('a tracked wrist keeps the grab alive as the tip crosses a cover crop', () => {
  const r = new Replay()
  r.mode = 'throw'
  r.width = 1280
  r.height = 800
  for (let i = 0; i < 20; i++) {
    const f = r.frame({ y: 60 - 15 * i, size: 240, gap: 0.12 })
    expect(f.pinched).toBe(true)
  }
  expect(r.frame({ y: -230, size: 240, gap: 0.8 }).action).toBe('up')
})

test.each([1000 / 60, 1000 / 30])('a moving grip coasts briefly without releasing at %f ms', (dt) => {
  const r = new Replay()
  r.mode = 'throw'
  let f = r.frame({ gap: 0.15 }, dt)
  for (let t = dt; t < 210; t += dt) f = r.frame({ x: 420 + t * 0.24, gap: 0.15 }, dt)
  const lost = r.step([], 54)
  expect(lost.prediction!.x).toBeGreaterThan(f.grip!.x)
  expect(lost.point).toEqual(f.point)
  expect(lost.action).toBeNull()
  const coast = r.step([], 64)
  expect(coast.prediction!.x - f.grip!.x).toBeLessThanOrEqual(40)
  expect(coast.action).toBeNull()
  expect(r.frame({ x: f.grip!.x, gap: 0.15 }, 22).prediction).toBeUndefined()
  expect(r.step([], 210).action).toBe('cancel')
})

test('an interrupted, rolling pinch releases once without grabbing again on reentry', () => {
  const r = new Replay()
  r.mode = 'throw'
  const sample = (n: number) => {
    const h = r.hand({ y: 410 - n * 10, size: 100 })
    const offset = 0.36 - n * 0.025
    h.image[12] = h.image[24] + 0.01
    h.image[13] = h.image[25] + (offset * 100) / r.height
    h.world[12] = h.world[24] + 0.009
    h.world[13] = h.world[25] + offset * 0.09
    h.world[14] = 0
    return h
  }
  for (let i = 0; i < 7; i++) r.step([sample(0)])
  for (let i = 1; i <= 5; i++) expect(r.step([sample(i)]).action).toBeNull()
  expect(r.step([], 30).action).toBeNull()
  expect(r.step([], 40)).toMatchObject({ action: 'up', stale: true, pinched: false })
  expect(r.step([], 140).action).toBeNull()
  expect(r.step([sample(8)]).action).toBeNull()
})

test('lifting a closed grip moves it without throwing or triggering a menu', () => {
  const r = new Replay()
  r.mode = 'throw'
  expect(r.sweep(0, -25, { gap: 0.15 })).toEqual(['down'])
})

test.each([33, 66, 100])('a quick wrist lift and thumb roll release once at %i ms per frame', (dt) => {
  const r = new Replay()
  r.mode = 'throw'
  function hold(y: number, span: number) {
    const hand = r.hand({ y, size: 100 })
    // A pinching thumb below the index catches up and passes it in projection.
    hand.image[12] = hand.image[24] + 0.01
    hand.image[13] = hand.image[25] + (span * 100) / r.height
    hand.world[12] = hand.world[24] + 0.009
    hand.world[13] = hand.world[25] + span * 0.09
    hand.world[14] = 0
    return r.step([hand], dt)
  }
  const events: Finger['action'][] = []
  for (let i = 0; i < 6; i++) events.push(hold(405, 0.4).action)
  for (let t = dt; t <= 300; t += dt) {
    events.push(hold(405 - t * 0.31, 0.4 - t * 0.0018).action)
  }
  for (let i = 0; i < 4; i++) events.push(hold(300, -0.12).action)
  expect(events.filter(Boolean)).toEqual(['down', 'up'])
  expect(r.frame({ y: 300, gap: 0.95 }, 260).action).toBeNull()
  expect(r.frame({ y: 300, gap: 0.17 }).action).toBe('down')
})
