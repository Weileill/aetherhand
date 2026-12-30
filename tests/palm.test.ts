import { Euler, Quaternion, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'
import { GestureEngine } from '../src/gesture'
import { PalmMenu, type PalmState } from '../src/gesture/palm'
import { WaterGesture } from '../src/gesture/water'
import type { RawHand } from '../src/types'

interface Shape {
  /** Curl of thumb to little finger: 0 straight, 1 folded into a fist. */
  curl?: number[]
  /** Fan of the fingers in radians between neighbors. */
  fan?: number
  /** Pinch the thumb against the index tip. */
  pinch?: boolean
  /** Turn of the hand about the vertical and the lateral axis. */
  yaw?: number
  pitch?: number
  roll?: number
  side?: RawHand['side']
  mirror?: boolean
  confidence?: number
  x?: number
  y?: number
}
const width = 402,
  height = 874,
  palm = 120

// An anatomical hand, palm to the lens and fingers up. x to the right, y up
// and z towards the viewer; MediaPipe's y and z point the other way.
function pose({
  curl = [0, 0, 0, 0, 0],
  fan = 0.2,
  pinch = false,
  yaw = 0,
  pitch = 0,
  roll = 0,
  side = 'right',
  mirror = false,
  confidence = 0.95,
  x = 200,
  y = 460,
}: Shape = {}): RawHand {
  const flip = side === 'right' ? 1 : -1
  const joints = [new Vector3()]
  const chain = (root: Vector3, angle: number, lengths: number[], bend: number) => {
    joints.push(root.clone())
    const p = root.clone()
    lengths.forEach((l, i) => {
      const fold = bend * [1.35, 3, 3.9][i]
      p.add(
        new Vector3(
          Math.sin(angle) * Math.cos(fold),
          Math.cos(angle) * Math.cos(fold),
          Math.sin(fold),
        ).multiplyScalar(l),
      )
      joints.push(p.clone())
    })
  }
  chain(
    new Vector3(0.026, 0.02, 0.006),
    0.42 + fan * 1.6 - curl[0] * 1.2,
    [0.036, 0.03, 0.025],
    curl[0] * 0.3,
  )
  ;[0.028, 0.008, -0.012, -0.03].forEach((at, i) =>
    chain(
      new Vector3(at, [0.088, 0.092, 0.087, 0.078][i], 0),
      (1.4 - i) * fan,
      [0.04, 0.026, 0.021],
      curl[i + 1],
    ),
  )
  if (pinch) joints[4] = joints[8].clone().add(new Vector3(0.006, -0.008, 0.004))
  const turn = new Quaternion().setFromEuler(new Euler(pitch, yaw, roll))
  const image = new Float32Array(63),
    world = new Float32Array(63)
  joints.forEach((v, i) => {
    // A right palm facing the lens has its index to the right of the picture.
    v.x *= flip
    v.applyQuaternion(turn)
    world.set([v.x, -v.y, -v.z], 3 * i)
    const s = palm / 0.092
    image.set([(x + v.x * s * (mirror ? -1 : 1)) / width, (y - (v.y - 0.06) * s) / height, 0], 3 * i)
  })
  return { image, world, side, confidence }
}
const fist = [0.6, 1, 1, 1, 1]

class Session {
  menu = new PalmMenu()
  time = 1000
  events: string[] = []
  state!: PalmState
  constructor(readonly base: Shape = {}) {}
  hold(shape: Shape | undefined, ms: number, dt = 33) {
    for (const end = this.time + ms; this.time < end;) {
      this.time += dt
      this.state = this.menu.update(shape && pose({ ...this.base, ...shape }), this.time, width, height, true)
      if (this.state.event) this.events.push(this.state.event)
    }
    return this
  }
  /** Move the hand in a straight line. */
  lean(dx: number, dy: number, ms = 200) {
    const n = Math.round(ms / 33)
    for (let i = 1; i <= n; i++) this.hold({ x: 200 + (dx * i) / n, y: 460 + (dy * i) / n }, 33)
    return this
  }
}

describe.each([
  ['right', false],
  ['left', false],
  ['right', true],
  ['left', true],
] as const)('%s hand, mirrored: %s', (side, mirror) => {
  test('a spread palm opens the wheel, leaning highlights and a fist selects', () => {
    const s = new Session({ side, mirror })
    s.hold({}, 330)
    expect(s.state.phase).toBe('charging')
    expect(s.state.progress).toBeGreaterThan(0.3)
    s.hold({}, 150)
    expect(s.events).toEqual(['open'])
    // Directions on screen, also in the mirrored front camera.
    s.lean(80, 0)
    expect(s.state.slot).toBe(2)
    s.hold({ x: 280, curl: fist }, 200)
    expect(s.events.at(-1)).toBe('select')
    expect(s.menu.busy).toBe(false)
  })

  test('the back of the hand never opens it', () => {
    expect(new Session({ side, mirror }).hold({ yaw: Math.PI }, 1500).events).toEqual([])
  })
})

describe('the palm gesture is unlike all others', () => {
  const others: [string, Shape][] = [
    ['pointing', { curl: [0.6, 0, 1, 1, 1] }],
    ['pinching, other fingers folded', { curl: [0, 0.35, 1, 1, 1], pinch: true }],
    ['pinching, other fingers spread (OK sign)', { curl: [0, 0.4, 0, 0, 0], pinch: true }],
    ['a C-shaped grip', { curl: [0.1, 0.45, 0.45, 0.45, 0.45] }],
    ['a fist', { curl: fist }],
    ['an open hand with the fingers together', { fan: 0.03 }],
    ['a relaxed hand', { fan: 0.09, curl: [0.1, 0.15, 0.18, 0.2, 0.22] }],
    ['a victory sign', { curl: [0.6, 0, 0, 1, 1] }],
    ['a cupped palm turned up', { pitch: -1, fan: 0.05, curl: [0.1, 0.2, 0.2, 0.2, 0.2] }],
    ['a spread hand lying flat', { pitch: -0.9 }],
    ['a hand seen from the side', { yaw: 1.2 }],
    ['an uncertain detection', { confidence: 0.6 }],
  ]
  test.each(others)('%s', (_, shape) => {
    for (const side of ['left', 'right'] as const) {
      const s = new Session({ side }).hold(shape, 1500)
      expect(s.events).toEqual([])
      expect(s.state.phase).toBe('idle')
    }
  })

  test('nor do a wave, a passing hand or a short opening between two pinches', () => {
    const s = new Session()
    for (let i = 0; i < 60; i++) s.hold({ x: 200 + 90 * Math.sin(i * 0.5) }, 33)
    for (let i = 0; i < 6; i++) s.hold({ curl: [0, 0.4, 0.8, 1, 1], pinch: true }, 260).hold({}, 230)
    expect(s.events).toEqual([])
  })

  test('holding up the palm neither grabs, swipes nor scoops', () => {
    const engine = new GestureEngine(),
      water = new WaterGesture()
    for (let t = 0; t < 1200; t += 33) {
      const finger = engine.update([pose({ y: 500 - t / 12 })], t, width, height, 'throw')
      expect(finger.action).toBeNull()
      expect(water.update(pose(), t, width, height, finger.pointing)).toBeUndefined()
    }
  })
})

describe('reliable in use', () => {
  const opened = (base?: Shape) => new Session(base).hold({}, 480)

  test('tolerates tilt, tremor, missing frames and a slow phone', () => {
    for (const shape of [{ yaw: 0.45 }, { pitch: 0.35 }, { pitch: -0.3 }, { roll: 0.5 }, { fan: 0.15 }])
      expect(opened(shape).events, JSON.stringify(shape)).toEqual(['open'])
    const s = new Session()
    for (let i = 0; i < 6; i++) s.hold({ x: 200 + (i % 3) * 5, y: 460 - (i % 2) * 6 }, 66).hold(undefined, 33)
    expect(s.events).toEqual(['open'])
    expect(new Session().hold({}, 600, 100).events).toEqual(['open'])
    const slow = new Session().hold({}, 820, 165).hold({ x: 280 }, 330, 165)
    expect(slow.hold({ x: 280, curl: fist }, 330, 165).events.at(-1)).toBe('select')
  })

  test('a stalled camera or a flickering handedness label cannot complete a dwell', () => {
    const stalled = new Session().hold({}, 100).hold(undefined, 33).hold({}, 500, 500)
    expect(stalled.events).toEqual([])
    const flipped = new Session()
    for (let i = 0; i < 8; i++) flipped.hold({}, 66).hold({ side: 'left', yaw: Math.PI }, 33)
    expect(flipped.events).toEqual([])
  })

  test('pointing, turning a fist away or losing it cannot confirm an item', () => {
    const right = () => opened().lean(80, 0)
    expect(right().hold({ x: 280, curl: [0.6, 0, 1, 1, 1] }, 170).events).not.toContain('select')
    expect(right().hold({ x: 280, yaw: Math.PI, curl: fist }, 330).events.at(-1)).toBe('cancel')
    const s = right().hold({ x: 280, curl: fist }, 33).hold(undefined, 160)
    expect(s.hold({ x: 280, curl: fist }, 33).events).not.toContain('select')
    expect(s.hold({ x: 280, curl: fist }, 99).events.at(-1)).toBe('select')
  })

  test('returning to the centre clears the previous choice before closing the hand', () => {
    const s = opened().lean(80, 0).hold({}, 66)
    expect(s.state.slot).toBeNull()
    expect(s.hold({ curl: fist }, 99).events.at(-1)).toBe('cancel')
  })

  test('all eight directions are reachable', () => {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4
      const s = opened().lean(70 * Math.sin(a), -70 * Math.cos(a))
      expect(s.state.slot).toBe(i)
      expect(
        s.hold({ x: 200 + 70 * Math.sin(a), y: 460 - 70 * Math.cos(a), curl: fist }, 150).events.at(-1),
      ).toBe('select')
    }
  })

  test('the choice survives the pull of a closing hand', () => {
    const s = opened().lean(0, -75).hold({ y: 385 }, 100)
    expect(s.state.slot).toBe(0)
    let last: PalmState | undefined
    for (let i = 1; i <= 8; i++) {
      s.hold({ x: 200 + i * 9, y: 385 + i * 9, curl: fist.map((c) => (c * i) / 8) }, 33)
      if (s.state.event === 'select') last ??= s.state
    }
    expect(last?.slot).toBe(0)
  })

  test('a pinch confirms as in the other menus', () => {
    const s = opened()
      .lean(-75, 0)
      .hold({ x: 125, curl: [0, 0.4, 0, 0, 0], pinch: true }, 150)
    expect(s.events.at(-1)).toBe('select')
  })

  test('a fist in the middle, a turned or a missing hand cancels', () => {
    expect(opened().hold({ curl: fist }, 200).events.at(-1)).toBe('cancel')
    expect(opened().lean(70, 0).hold({ yaw: Math.PI }, 400).events.at(-1)).toBe('cancel')
    expect(opened().lean(70, 0).hold(undefined, 500).events.at(-1)).not.toBe('cancel')
    expect(opened().lean(70, 0).hold(undefined, 800).events.at(-1)).toBe('cancel')
  })

  test('opening the fist afterwards does not call the menu again, doing something else rearms it', () => {
    const s = opened().lean(75, 0).hold({ x: 275, curl: fist }, 1500).hold({ x: 275 }, 1500)
    expect(s.events.filter((e) => e === 'open')).toHaveLength(1)
    s.hold({ curl: [0, 0.4, 1, 1, 1], pinch: true }, 500).hold({}, 520)
    expect(s.events.filter((e) => e === 'open')).toHaveLength(2)
  })

  test('the confirming fist cannot grab, the next pinch can', () => {
    const engine = new GestureEngine()
    let t = 0
    const run = (shape: Shape, ms: number) => {
      const actions = []
      for (const end = t + ms; t < end; t += 33) {
        const { action } = engine.update([pose(shape)], t, width, height, 'throw')
        if (action) actions.push(action)
      }
      return actions
    }
    engine.resume(t)
    expect(run({ curl: fist }, 900)).toEqual([])
    expect(run({ curl: [0, 0.3, 1, 1, 1] }, 200)).toEqual([])
    expect(run({ curl: [0, 0.3, 1, 1, 1], pinch: true }, 400)).toEqual(['down'])
  })
})
