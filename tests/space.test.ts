import { Euler, Group, Quaternion, Vector3 } from 'three'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resolveContact, sampleDepth, square } from '../src/game/contact'
import { atRange, fromScene, projection, toScreen } from '../src/game/flight'
import { Bearings, stand, Turn, type Sensor } from '../src/game/space'
import { Throws } from '../src/game/throws'
import { palmDistance, palmTurn } from '../src/hand/orient'
import type { Studio } from '../src/render/studio'
import { Anchors } from '../src/tracking/anchors'
import { attitude, Motion } from '../src/tracking/motion'
import { Calibration, metres, Overlap } from '../src/tracking/scale'
import type { DepthMap } from '../src/tracking/depth'
import type { RawHand } from '../src/types'

const crop = { x: -120, y: 0, w: 640, h: 800 }
const view = projection(400, 800, crop)
const sensor: Sensor = { fx: view.focal / crop.w, fy: view.focal / crop.h }
const yaw = (angle: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle)
const near = (a: Vector3, b: [number, number, number]) =>
  b.forEach((v, i) => expect(a.getComponent(i)).toBeCloseTo(v, 5))

test('the last visible point of a fast flick coincides with the impact in the rendered scene', () => {
  const crop = { x: 0, y: 0, w: 400, h: 600 }
  const view = projection(400, 600, crop)
  const props = new Group()
  const stage = {
    view,
    crop,
    mirror: false,
    props,
    grasp: new Group(),
    up: new Vector3(0, 1, 0),
    light: new Vector3(0, 1, 1),
    depthMask: { set: vi.fn() },
  } as unknown as Studio
  const field = new Throws(stage, vi.fn())
  field.kind = 'ink'
  field.scenery = {
    width: 30,
    height: 45,
    distance: new Float32Array(30 * 45).fill(2),
    luma: new Uint8Array(),
    time: 0,
  }
  field.begin({ x: 125, y: 475, time: 0, palm: 0 })
  field.move({ x: 125, y: 475, time: 180, palm: 0 })
  const before = field.update(180)!
  field.move({ x: 210, y: 475, time: 196, palm: 0 })
  const marker = field.update(196)!
  expect(marker.x - before.x).toBeGreaterThan(100)
  expect(field.release(196)).toBe(true)
  field.update(performance.now() + 700)
  const impact = fromScene(props.children.at(-1)!.position, view)
  for (const point of [marker, marker.path.at(-1)!]) {
    expect(point.x).toBeCloseTo(impact.x, 4)
    expect(point.y).toBeCloseTo(impact.y, 4)
  }
  field.clear()
})

test('impact size follows the held scale, and old or off-screen marks release their geometry', () => {
  const stage = {
    view,
    crop: { ...crop },
    mirror: false,
    props: new Group(),
    grasp: new Group(),
    up: new Vector3(0, 1, 0),
    light: new Vector3(0, 1, 1),
  } as unknown as Studio
  const field = new Throws(stage, vi.fn())
  field.kind = 'ink'
  const throwAt = (scale: number) => {
    field.scale = scale
    field.begin({ x: 200, y: 480, palm: 0, time: 0 })
    field.move({ x: 200, y: 480, palm: 0, time: 300 })
    expect(field.release(300)).toBe(true)
    field.update(performance.now() + 1000)
    return stage.props.children.at(-1)!
  }
  const small = throwAt(0.5),
    large = throwAt(2)
  expect(large.scale.x / small.scale.x).toBeCloseTo(4)
  for (let i = 0; i < 5; i++) throwAt(1)
  expect(small.parent).toBeNull()
  expect(large.parent).toBe(stage.props)
  field.update(performance.now() + 41000)
  expect(field.effects.items).toBe(6)
  field.update(performance.now() + 46000)
  expect(field.active).toBe(false)
  expect(stage.props.children).toHaveLength(0)
  throwAt(1)
  stage.crop.x -= view.width
  field.update(performance.now() + 1010)
  expect(field.active).toBe(false)
  expect(stage.props.children).toHaveLength(0)
})

describe('rotation of the phone', () => {
  test('stopping before the permission prompt closes invalidates the pending listener', async () => {
    const listen = vi.fn()
    vi.stubGlobal('addEventListener', listen)
    vi.stubGlobal('removeEventListener', vi.fn())
    vi.stubGlobal('DeviceOrientationEvent', { requestPermission: async () => 'granted' })
    try {
      const motion = new Motion()
      const pending = motion.start()
      motion.stop()
      await pending
      expect(listen).not.toHaveBeenCalled()
      await motion.start()
      expect(listen).toHaveBeenCalledOnce()
      motion.stop()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('an upright phone sees the horizon, and one lying on a table sees the floor', () => {
    const forward = (q: Quaternion) => new Vector3(0, 0, -1).applyQuaternion(q)
    const top = (q: Quaternion) => new Vector3(0, 1, 0).applyQuaternion(q)
    near(forward(attitude(0, 90, 0, 0)), [0, 0, -1])
    near(top(attitude(0, 90, 0, 0)), [0, 1, 0])
    near(forward(attitude(0, 0, 0, 0)), [0, -1, 0])
    // Held sideways with the screen rotated to match: still level.
    near(top(attitude(0, 0, -90, 90)), [0, 1, 0])
    near(top(attitude(0, 0, 90, 270)), [0, 1, 0])
  })

  test('looks up the pose of an earlier frame and expires when the sensor stops', () => {
    const motion = new Motion()
    expect(motion.at(0)).toBeUndefined()
    motion.add(0, yaw(0))
    motion.add(100, yaw(0.4))
    const delay = 30
    expect(motion.at(50 + delay)!.angleTo(yaw(0.2))).toBeLessThan(1e-6)
    expect(motion.at(100 + delay, true)!.angleTo(yaw(0.4 + Math.PI))).toBeLessThan(1e-6)
    expect(motion.at(500)).toBeUndefined()
  })

  test('a point keeps its direction and range in the room, in both kinds of picture', () => {
    const world = new Vector3(0.3, -0.4, -2)
    const from = yaw(0.1),
      to = new Quaternion().setFromEuler(new Euler(0.17, -0.12, 0.25))
    for (const mirrored of [false, true]) {
      const inCamera = (q: Quaternion) => world.clone().applyQuaternion(q.clone().invert())
      const onSensor = (v: Vector3) => ({
        x: 0.5 - (v.x * sensor.fx) / v.z,
        y: 0.5 + (v.y * sensor.fy) / v.z,
      })
      const before = inCamera(from),
        after = inCamera(to)
      const moved = new Turn(from, to, sensor).at(onSensor(before))!
      expect(moved.x).toBeCloseTo(onSensor(after).x, 6)
      expect(moved.y).toBeCloseTo(onSensor(after).y, 6)
      expect(moved.k * -before.z).toBeCloseTo(-after.z, 6)
      const bearings = new Bearings()
      bearings.set(to, mirrored)
      const shown = (v: Vector3) => (mirrored ? v.clone().setX(-v.x) : v)
      const turned = shown(before).clone().applyQuaternion(bearings.since(from)!)
      near(turned, shown(after).toArray())
      const placed = atRange(toScreen(moved, crop, mirrored), world.length(), view)
      near(new Vector3().copy(placed), shown(after).toArray())
    }
    expect(new Turn(yaw(0), yaw(2), sensor).at({ x: 0.5, y: 0.5 })).toBeUndefined()
  })

  test('gravity stays vertical on screen when the phone leans or looks down', () => {
    const bearings = new Bearings()
    expect(bearings.up).toBeUndefined()
    bearings.set(attitude(30, 45, 0, 0), false)
    near(bearings.up!, [0, Math.SQRT1_2, Math.SQRT1_2])
  })
})

describe('landing', () => {
  test('objects stand along the normal with their top uphill', () => {
    const up = new Vector3(0, 1, 0)
    for (const n of [
      new Vector3(0, 0, 1),
      new Vector3(0.6, 0, 0.8),
      new Vector3(0, 1, 0),
      new Vector3(-0.2, 0.7, 0.6),
    ]) {
      const q = stand(new Quaternion(), n, up)
      const normal = n.clone().normalize()
      near(new Vector3(0, 0, 1).applyQuaternion(q), normal.toArray())
      const top = new Vector3(0, 1, 0).applyQuaternion(q)
      if (normal.y < 0.98) expect(top.y).toBeGreaterThan(0)
      else expect(top.z).toBeCloseTo(-1)
      const right = new Vector3(1, 0, 0).applyQuaternion(q)
      expect(right.cross(top).dot(normal)).toBeCloseTo(1)
    }
  })

  test('a noisy slope settles on the floor or a wall, a ramp is kept', () => {
    const up = { x: 0, y: 0.8, z: 0.6 }
    const dot = (a: typeof up, b: typeof up) => a.x * b.x + a.y * b.y + a.z * b.z
    const floor = square({ x: 0.2, y: 0.75, z: 0.63 }, up)
    expect(dot(floor, up)).toBeGreaterThan(0.995)
    const wall = square({ x: 0, y: -0.4, z: 0.917 }, up)
    expect(Math.abs(dot(wall, up))).toBeLessThan(0.05)
    const ramp = { x: 0, y: 0, z: 1 }
    const slanted = square(ramp, up)
    expect(slanted).toEqual(ramp)
    expect(square(ramp, undefined)).toBe(ramp)
  })

  test('an empty sky never holds an object, but an obstacle in front of it does', () => {
    const map = (fn: (x: number) => number): DepthMap => ({
      width: 80,
      height: 100,
      time: 0,
      luma: new Uint8Array(0),
      distance: Float32Array.from({ length: 8000 }, (_, i) => fn((i % 80) / 80)),
    })
    const lens = { view, crop, mirror: false }
    const shot = { aim: { x: 280, y: 300 }, spin: 1, depth: 2, duration: 0.33 }
    const from = { x: -0.1, y: -0.2, z: -0.4 }
    const sky = map(() => 12)
    expect(resolveContact(shot, from, 0.05, lens, sky).surface).toBe('open')
    expect(resolveContact(shot, from, 0.05, lens).surface).toBe('estimate')
    const post = map((x) => (x > 0.35 && x < 0.62 ? 1.2 : 12))
    expect(resolveContact(shot, from, 0.05, lens, post).surface).toBe('depth')
  })

  test('an old depth map still answers for the same direction after a turn', () => {
    const map: DepthMap = {
      width: 100,
      height: 100,
      time: 0,
      luma: new Uint8Array(0),
      distance: Float32Array.from({ length: 10000 }, (_, i) => (i % 100 < 50 ? 1.5 : 3)),
    }
    const then = yaw(0),
      now = yaw(-0.3)
    const p = new Turn(then, now, sensor).at({ x: 0.7, y: 0.5 })!
    map.warp = new Turn(now, then, sensor)
    expect(sampleDepth(map, p)).toBeCloseTo(3 * p.k, 5)
    expect(p.x).toBeLessThan(0.5)
  })
})

describe('anchors with a rotation sensor', () => {
  const width = 192,
    height = 128
  const samples = new Uint8ClampedArray(width * height * 4)
  const source = { width, height } as HTMLCanvasElement
  beforeEach(() => {
    const ctx = { canvas: {}, drawImage() {}, getImageData: () => ({ data: samples }) }
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('a blank wall turns with the phone, leaves the picture and returns to the same place', () => {
    const anchors = new Anchors()
    samples.fill(128)
    anchors.update(source, 0, { pose: yaw(0), sensor })
    const target = anchors.acquire(0.6, 0.4)
    anchors.update(source, 33, { pose: yaw(0.1), sensor })
    const expected = new Turn(yaw(0), yaw(0.1), sensor).at({ x: 0.6, y: 0.4 })!
    expect(target.x).toBeCloseTo(expected.x, 6)
    expect(target.y).toBeCloseTo(expected.y, 6)
    for (const angle of [0.7, 1.4, 2.6]) anchors.update(source, 100, { pose: yaw(angle), sensor })
    expect(target.x < 0 || target.x > 1).toBe(true)
    anchors.update(source, 900, { pose: yaw(0), sensor })
    expect(target.x).toBeCloseTo(0.6, 6)
    expect(target.y).toBeCloseTo(0.4, 6)
  })
})

describe('palm', () => {
  // A right hand held up in front of the rear camera, palm towards the lens.
  // The image has y down, and world z grows away from the camera.
  function hand(turn: Quaternion, distance: number, mirrored: boolean): RawHand {
    const world = new Float32Array(63),
      image = new Float32Array(63)
    for (let i = 0; i < 21; i++) {
      const finger = Math.max(0, Math.floor((i - 1) / 4)),
        joint = i ? ((i - 1) % 4) + 1 : 0
      // MediaPipe places the origin near the middle of the hand.
      const p = new Vector3(
        i ? 0.035 - finger * 0.0175 : 0,
        joint * 0.022 + (i ? 0.068 : 0) - 0.117,
        0.004 * joint - 0.01,
      )
      p.applyQuaternion(turn)
      world.set([p.x, -p.y, -p.z], 3 * i)
      const sx = 0.5 + (p.x * sensor.fx) / (distance - p.z),
        sy = 0.5 - (p.y * sensor.fy) / (distance - p.z)
      const s = toScreen({ x: sx, y: sy }, crop, mirrored)
      image.set([s.x / view.width, s.y / view.height, 0], 3 * i)
    }
    return { image, world, side: 'right', confidence: 0.97 }
  }

  test.each([false, true])(
    'its rotation is proper and follows the hand on screen (mirrored: %s)',
    (mirrored) => {
      const rest = palmTurn(hand(new Quaternion(), 0.4, mirrored), mirrored)!
      expect(rest.length()).toBeCloseTo(1)
      const lean = new Quaternion().setFromEuler(new Euler(0.4, -0.3, 0.5))
      const turned = palmTurn(hand(lean, 0.4, mirrored), mirrored)!
      const shown = mirrored ? new Quaternion(lean.x, -lean.y, -lean.z, lean.w) : lean
      expect(turned.multiply(rest.invert()).angleTo(shown)).toBeLessThan(1e-3)
      const up = new Vector3(0, 1, 0).applyQuaternion(
        palmTurn(hand(new Quaternion(), 0.4, mirrored), mirrored)!,
      )
      expect(up.y).toBeGreaterThan(0.95)
    },
  )

  test('its distance does not change when the hand folds towards the lens', () => {
    for (const pitch of [0, 0.5, -0.9]) {
      const lean = new Quaternion().setFromEuler(new Euler(pitch, 0.2, 0))
      const d = palmDistance(hand(lean, 0.45, false), view, false)!
      expect(Math.abs(d - 0.45)).toBeLessThan(0.05)
    }
    expect(palmDistance(hand(new Quaternion(), 0.45, true), view, true)).toBeCloseTo(0.45, 1)
  })

  test('the projected palm lands where the scene places it', () => {
    const p = atRange({ x: 90, y: 310 }, 0.7, view)
    expect(fromScene(p, view).x).toBeCloseTo(90)
    expect(fromScene(p, view).y).toBeCloseTo(310)
  })
})

describe('scale of the depth network', () => {
  test('the hand fixes the unit, and later maps stay aligned when the output is rescaled', () => {
    const scale = new Calibration()
    const wall = 2.4
    const raw = (d: number, unit: number) => unit * (1 / d - 0.05)
    const first = scale.next(raw(0.8, 7), undefined, { raw: raw(0.4, 7), metres: 0.4 })!
    expect(metres(raw(wall, 7), first)).toBeCloseTo(wall)
    // Something close enters. The network changes its unit for the same wall.
    const overlap = new Overlap()
    for (let i = 0; i < 200; i++) {
      const d = 1 + (i % 20) / 8
      overlap.add(raw(d, 4.4), 1 / d)
    }
    const next = scale.next(raw(0.5, 4.4), overlap.fit(50))!
    expect(metres(raw(wall, 4.4), next)).toBeCloseTo(wall)
    expect(metres(0, next)).toBe(12)
  })

  test('a wrong first guess converges on the measured hand', () => {
    const scale = new Calibration()
    scale.next(9)
    let fit = scale.next(9, undefined, { raw: 5, metres: 0.35 })!
    for (let i = 0; i < 25; i++) fit = scale.next(9, fit, { raw: 5, metres: 0.45 })!
    expect(metres(5, fit)).toBeCloseTo(0.45, 1)
  })

  test('a uniform overlap or too few pixels is not a fit', () => {
    const flat = new Overlap()
    for (let i = 0; i < 100; i++) flat.add(3, 0.5)
    expect(flat.fit(50)).toBeUndefined()
    expect(flat.fit(500)).toBeUndefined()
    expect(new Calibration().next(0)).toBeUndefined()
  })
})
