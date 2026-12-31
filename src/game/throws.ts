import {
  Box3,
  CanvasTexture,
  Group,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type BufferAttribute,
} from 'three'
import { Water } from '../models/water'
import { Shade } from '../models/shade'
import { palmDistance } from '../hand/orient'
import { DepthCamera, type DepthMap } from '../tracking/depth'
import { Motion } from '../tracking/motion'
import { ObjectTracker } from '../tracking/objects'
import { clearSight, resolveContact, type Contact } from './contact'
import { contactBurst, projectile, type Kind } from '../models/projectiles'
import { dispose, type Studio } from '../render/studio'
import { Anchors, type Anchor } from '../tracking/anchors'
import { Bearings, sensorOf, stand } from './space'
import {
  atDepth,
  atRange,
  clamp,
  flight,
  fromScene,
  grip,
  solve,
  toSensor,
  toScreen,
  type Sample,
} from './flight'
import type { Solid } from '../sketch'
import type { CameraFrame, Point } from '../types'

interface Item {
  model: Object3D
  water?: Water
  kind: Kind
  color: string
}
interface Airborne extends Item {
  born: number
  from: Vector3
  diameter: number
  duration: number
  /** Distance from the lens. Unlike depth it survives a turn of the phone. */
  range: number
  lock: Anchor
  /** Nothing within reach: fly on instead of sticking to the air. */
  open: boolean
  /** Camera rotation at the release. All vectors below are relative to it. */
  pose?: Quaternion
  up: Vector3
  normal: Vector3
  surface: Quaternion
  held: Quaternion
  rest: Quaternion
  /** Clearance of a solid that rests on the surface, in object sizes. */
  lift: number
  tumble: Vector3
  turns: number
  shade?: Shade
  splashed?: boolean
  hit?: ReturnType<typeof contactBurst>
}
interface Held extends Item {
  track: Sample[]
  prediction?: Sample
  rubbed: number
  start: number
  power: number
  center: Vector3
  diameter: number
  last: number
  /** Upright in the room when it formed, then fixed to the palm. */
  upright: Quaternion
  palm?: Quaternion
  turn: Quaternion
}
/** Everything the interface needs to draw the expected flight. */
export interface Mark extends Point {
  surface: Contact['surface']
  /** Axes of the surface on screen, as a 2D matrix of unit length. */
  tilt: [number, number, number, number]
  path: (Point & { size: number })[]
  /** Length of the path that the held object covers. */
  start: number
}

const vertical = new Vector3(0, 1, 0)
const depthAxis = new Vector3(0, 0, 1)
const steps = 28
const minimumHold = 95
const quarter = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
const turning = new Quaternion()
const vector = new Vector3(),
  across = new Vector3(),
  above = new Vector3()

function rolled(angle = 0, mirror: boolean) {
  return new Quaternion().setFromAxisAngle(depthAxis, mirror ? angle : -angle)
}
function discard(item: Item) {
  if (item.water) item.water.dispose()
  else dispose(item.model)
}
export class Throws {
  readonly motion = new Motion()
  private objects = new ObjectTracker()
  private depth = new DepthCamera()
  private bearings = new Bearings()
  private refraction?: CanvasTexture
  private hand?: Float32Array

  /** Distances for a still picture, which needs no estimation. */
  scenery?: DepthMap
  private anchors = new Anchors()
  private hold?: Held
  private flying: Airborne[] = []
  private blueprint?: Mesh
  private display?: Object3D
  kind: Kind = 'ice'
  color = '#14bcec'
  constructor(
    private stage: Studio,
    private landed: (kind: Kind) => void,
  ) {}
  get held() {
    return !!this.hold
  }
  get active() {
    return !!this.flying.length || !!this.display
  }
  get hasModel() {
    return !!this.blueprint
  }
  get strength() {
    return this.hold?.power ?? 0
  }
  observe(frame: CameraFrame, scan: boolean) {
    const { source, timeMs, hands, mirrored, live } = frame
    const sight = live ? this.sight(timeMs, mirrored) : this.follow(source, timeMs, mirrored)
    this.hand = hands[0]?.image
    if (scan) {
      const { view, crop } = this.stage
      const sensor = { width: crop.w, height: crop.h, focal: view.focal }
      const metres = hands[0] && palmDistance(hands[0], sensor, false)
      this.objects.observe(source, timeMs, this.hand, sight?.pose)
      this.depth.observe(source, timeMs, { hand: hands[0], metres, aiming: this.held, sight })
      return metres
    }
  }
  get diagnostics() {
    return { depthMs: this.depth.elapsed, mapped: !!this.depth.map, gyro: !!this.bearings.pose }
  }
  private sight(timeMs: number, mirrored: boolean) {
    const pose = this.motion.at(timeMs, mirrored)
    return pose && { pose, sensor: sensorOf(this.stage.view, this.stage.crop) }
  }
  /** Keep landed objects attached to the picture that is on display. */
  follow(source: HTMLCanvasElement | HTMLVideoElement, timeMs: number, mirrored: boolean) {
    const { view, crop, mirror } = this.stage
    const sight = this.sight(timeMs, mirrored)
    this.bearings.set(sight?.pose, mirrored)
    this.anchors.update(source, timeMs, sight)
    this.depth.align(source, timeMs, sight)
    this.stage.depthMask.set(this.flying.length ? this.depth.map : undefined, crop, mirror, view)
    this.stage.depthMask.turn(this.bearings.since(this.depth.pose))
    this.stage.up.copy(this.bearings.up ?? vertical)
    if (this.refraction && (this.hold?.water || this.flying.some((p) => p.water)))
      this.refraction.needsUpdate = true
    return sight
  }
  stopTracking() {
    this.hand = undefined
    this.bearings.set(undefined, false)
    this.stage.up.copy(vertical)
    this.stage.depthMask.turn(undefined)
    this.stage.depthMask.set(undefined, this.stage.crop, this.stage.mirror, this.stage.view)
    this.depth.stop()
    this.objects.stop()
    this.refraction?.dispose()
    this.refraction = undefined
  }
  private scoop() {
    if (!this.refraction) {
      const tex = (this.refraction = new CanvasTexture(this.stage.backdrop))
      tex.colorSpace = SRGBColorSpace
      tex.minFilter = LinearFilter
      tex.generateMipmaps = false
    }
    this.refraction.needsUpdate = true
    return new Water(this.refraction)
  }
  private custom() {
    const saved = this.blueprint!
    return new Mesh(saved.geometry.clone(), (saved.material as MeshStandardMaterial).clone())
  }
  create(solid: Solid, color: string) {
    if (this.blueprint) dispose(this.blueprint)
    this.blueprint = new Mesh(
      solid.geometry,
      new MeshStandardMaterial({ color, roughness: 0.26, metalness: 0.28 }),
    )
    this.equip('custom')
  }
  async export() {
    if (!this.blueprint) return
    const object = this.custom()
    try {
      object.name = 'AetherHand'
      const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
      const data = await new GLTFExporter().parseAsync(object, { binary: true })
      if (!(data instanceof ArrayBuffer)) throw new Error('GLB')
      return new Blob([data], { type: 'model/gltf-binary' })
    } finally {
      dispose(object)
    }
  }
  private dismiss() {
    if (this.display) dispose(this.display)
    this.display = undefined
  }
  /** Compile the shaders of an object and its impact before the first throw.
   * Compilation in the middle of a throw freezes a phone for a moment. */
  prepare() {
    const { kind, stage } = this
    stage.warm(kind, () => {
      const set = new Group()
      if (kind === 'water') set.add(new Water(stage.blank).root)
      else {
        set.add(new Shade().mesh, contactBurst(kind, this.color).root)
        if (kind !== 'custom') set.add(projectile(kind, this.color))
      }
      return set
    })
  }
  equip(kind: Kind) {
    this.cancel()
    this.dismiss()
    this.kind = kind
    this.prepare()
    if (kind === 'custom' && this.blueprint) {
      this.display = this.custom()
      this.stage.props.add(this.display)
    }
  }
  begin(p: Sample) {
    this.cancel()
    this.dismiss()
    const kind = this.kind,
      color = this.color
    const water = kind === 'water' ? this.scoop() : undefined
    const model = kind === 'water' ? water!.root : kind === 'custom' ? this.custom() : projectile(kind, color)
    this.stage.grasp.add(model)
    this.hold = {
      model,
      water,
      kind,
      color,
      center: new Vector3(),
      diameter: 0,
      last: p.time,
      start: p.time,
      track: [p],
      rubbed: 0,
      power: 0,
      upright: new Quaternion().setFromUnitVectors(vertical, this.stage.up),
      turn: new Quaternion(),
    }
    this.placeInHand(this.hold, p.time)
  }
  /** A missing hand may move the model briefly. It cannot add rubbing
   * energy or become a reference point for the next measured velocity. */
  predict(point: Point, time: number) {
    const h = this.hold
    const last = h?.track.at(-1)
    if (!h || !last?.palm || time <= last.time) return
    h.prediction = { ...last, ...point, time }
  }
  move(sample: Sample) {
    const h = this.hold
    if (!h) return
    const last = h.track[h.track.length - 1]
    if (sample.time <= last.time) return
    h.prediction = undefined
    const unit = Math.min(this.stage.view.width, this.stage.view.height)
    const d = Math.hypot(last.x - sample.x, last.y - sample.y)
    if (d > 0.004 * unit) h.rubbed += Math.min(0.08, d / unit)
    h.track.push({
      ...sample,
      palm: sample.palm && last.palm ? last.palm * 0.6 + sample.palm * 0.4 : sample.palm,
    })
    if (h.track.length > 30) h.track.shift()
  }
  private placeInHand(h: Held, now: number) {
    const end = h.prediction ?? h.track[h.track.length - 1]
    const age = Math.max(0, (now - h.start) / 1000)
    const dt = clamp((now - h.last) / 1000, 0, 0.066)
    h.last = Math.max(h.last, now)
    h.power = h.water
      ? clamp(age / 0.48 + h.rubbed * 0.4, 0.03, 1)
      : clamp(h.rubbed * 1.14 + age * 0.16, 0, 1)
    const { place, size } = grip(
      h.water && end.palm ? { ...end, outward: { x: 0, y: -1 } } : end,
      this.stage.view,
      h.power,
    )
    h.center.copy(place)
    if (h.water) {
      h.diameter = clamp(size * 1.35, 0.1, 0.19)
      h.water.hold(h.center, h.diameter, h.power, dt, !!end.palm, this.bearings.up)
    } else {
      h.model.position.copy(place)
      const rise = 1 - Math.exp(-age * 13) * Math.cos(15 * age)
      h.model.scale.setScalar(size * (0.14 + 0.86 * rise))
      if (end.turn) {
        // Turn with the palm. Landmarks jitter by a few degrees at rest.
        h.palm ??= end.turn.clone().invert()
        h.turn.slerp(turning.copy(end.turn).multiply(h.palm), 1 - Math.exp(-dt * 17))
      }
      // An object in the fingers only rolls when they rub it.
      const spin = h.rubbed * 4 + (end.turn ? 0 : age * (h.kind === 'custom' ? 0.26 : 0.82))
      h.model.quaternion
        .setFromAxisAngle(vertical, h.kind === 'custom' ? 0.53 * Math.sin(spin * 2) : spin)
        .premultiply(h.upright)
        .premultiply(h.turn)
      h.diameter = h.model.scale.x
    }
    const { view, crop, mirror } = this.stage
    // The practice photo was taken with a level camera.
    const captured = this.objects.pose,
      displayed = this.bearings.pose
    const lens = {
      view,
      crop,
      mirror,
      up: this.scenery ? vertical : this.bearings.up,
      objectView: captured && displayed ? { captured, displayed } : undefined,
    }
    const shot = solve(h.track, view, h.power, now, h.prediction)
    shot.aim = clearSight(shot.aim, this.hand, lens, h.center, h.diameter * 0.52)
    return resolveContact(
      shot,
      h.center,
      h.diameter * 0.47,
      lens,
      this.scenery ?? this.depth.map,
      this.objects.detections,
    )
  }
  /** Project the exact flight that would start on release, without a second smoothing delay. */
  private preview(h: Held, contact: Contact): Mark {
    const { view, up } = this.stage
    const target = new Vector3().copy(atDepth(contact.aim, contact.depth, view))
    const { duration } = contact
    const reach = contact.surface === 'open' ? 1.35 : 1
    const path = Array.from({ length: steps }, (_, i) => {
      const at = flight(h.center, target, (duration * reach * i) / (steps - 1), duration, up)
      return { ...fromScene(at, view), size: view.focal / Math.max(0.1, -at.z) }
    })
    // Project two directions on the surface to lay the marker flat on it.
    const at = contact.aim
    const side = 0.02,
      unit = (-target.z / view.focal) * (1 / side)
    stand(turning, contact.surface === 'open' ? depthAxis : across.copy(contact.normal), up)
    const along = (x: number, y: number) => {
      const p = fromScene(
        new Vector3(x, y, 0).applyQuaternion(turning).multiplyScalar(side).add(target),
        view,
      )
      return [(p.x - at.x) * unit, (p.y - at.y) * unit]
    }
    const [a, b] = along(1, 0),
      [c, d] = along(0, -1)
    const start = (h.diameter * 0.55 * view.focal) / Math.max(0.1, -h.center.z)
    return { ...at, surface: contact.surface, tilt: [a, b, c, d], path, start }
  }
  release(now: number) {
    const h = this.hold
    if (!h) return false
    this.hold = undefined
    if (now - h.start < minimumHold) {
      discard(h)
      return false
    }
    const { aim, depth, duration, spin, normal, surface } = this.placeInHand(h, now)
    const { view, crop, mirror, up } = this.stage
    this.stage.props.add(h.model)
    const target = new Vector3().copy(atDepth(aim, depth, view))
    const orientation = new Vector3().copy(normal)
    const open = surface === 'open'
    h.water?.release(h.center, target, duration, orientation, !open)
    const point = toSensor(aim, crop, mirror)
    const lock = this.anchors.acquire(point.x, point.y)
    if (this.flying.length >= 4) this.retire(this.flying.shift()!)
    const lying = stand(new Quaternion(), orientation, up)
    const rest = lying.clone()
    let lift = 0
    if (h.kind === 'custom') {
      // Stand on a floor or a table. Lie flat against a wall.
      const { min } = new Box3().setFromBufferAttribute(
        (h.model as Mesh).geometry.getAttribute('position') as BufferAttribute,
      )
      const level = orientation.dot(up) > 0.6
      if (level) rest.multiply(quarter)
      lift = -(level ? min.y : min.z)
    }
    const shade = h.water || open ? undefined : new Shade()
    if (shade) this.stage.props.add(shade.mesh)
    this.flying.push({
      model: h.model,
      water: h.water,
      normal: orientation,
      up: up.clone(),
      surface: lying,
      rest,
      lift,
      kind: h.kind,
      color: h.color,
      lock,
      open,
      range: target.length(),
      duration,
      held: h.model.quaternion.clone(),
      // Roll forward about the horizontal axis across the flight.
      tumble: new Vector3().crossVectors(up, target.clone().sub(h.center)).normalize(),
      turns: h.kind === 'custom' ? 1 : spin * 0.5 + 1,
      from: h.center,
      diameter: h.diameter,
      pose: this.bearings.pose,
      shade,
      born: performance.now(),
    })
    return true
  }
  private retire(p: Airborne) {
    this.anchors.release(p.lock)
    if (p.hit) dispose(p.hit.root)
    p.shade?.dispose()
    discard(p)
  }
  cancel() {
    if (this.hold) discard(this.hold)
    this.hold = undefined
  }
  clear() {
    this.cancel()
    this.dismiss()
    for (const p of this.flying) this.retire(p)
    this.flying = []
    this.anchors.reset()
  }
  update(now: number): Mark | undefined {
    const { view, crop, mirror } = this.stage
    if (this.display) {
      const center = atDepth({ x: view.width * 0.5, y: view.height * 0.47 }, 0.55, view)
      this.display.position.copy(center)
      this.display.rotation.set(-0.15, Math.sin(now * 0.0016) * 0.87, 0.06)
      this.display.scale.setScalar((0.55 * Math.min(view.width, view.height) * 0.29) / view.focal)
    }
    if (this.scenery)
      this.stage.depthMask.set(this.flying.length ? this.scenery : undefined, crop, mirror, view)
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const p = this.flying[i]
      const age = (now - p.born) / 1000 - p.duration
      if (age >= (p.open ? 1.7 : 6)) {
        this.retire(p)
        this.flying.splice(i, 1)
        continue
      }
      // A sensor measures how the room turned on screen. Without one, the
      // tracked patch still reveals a roll of the phone.
      const turn = this.bearings.since(p.pose) ?? rolled(p.lock.angle, mirror)
      const place = toScreen(p.lock, crop, mirror)
      const goal = new Vector3().copy(atRange(place, p.range / clamp(p.lock.scale, 0.64, 1.8), view))
      if (p.water) this.pour(p, age, goal, turn)
      else if (age < 0 || p.open) this.fly(p, age, goal, turn)
      else this.land(p, age, goal, turn)
    }
    if (!this.hold) return
    const h = this.hold
    const contact = this.placeInHand(h, now)
    // Measure the actual grip, excluding time spent waiting on the hand model.
    const last = h.track[h.track.length - 1]
    if ((last.palm ? last.time : now) - h.start < minimumHold) return
    return this.preview(h, contact)
  }
  private strike(p: Airborne, age: number) {
    if (age < 0.25 && this.stage.props.visible) this.landed(p.kind)
  }
  private pour(p: Airborne, age: number, goal: Vector3, turn: Quaternion) {
    p.water!.flight(age + p.duration, goal, turn)
    if (age < 0 || p.splashed || p.open) return
    p.splashed = true
    this.strike(p, age)
  }
  private fly(p: Airborne, age: number, goal: Vector3, turn: Quaternion) {
    const { model } = p
    const t = age + p.duration
    const u = t / p.duration
    const up = vector.copy(p.up).applyQuaternion(turn)
    const from = above.copy(p.from).applyQuaternion(turn)
    model.position.copy(flight(from, goal, t, p.duration, up))
    model.scale.setScalar(p.diameter)
    model.quaternion
      .setFromAxisAngle(p.tumble, Math.PI * 2 * p.turns * u)
      .multiply(p.held)
      .premultiply(turn)
    if (!p.shade) return
    const normal = across.copy(p.normal).applyQuaternion(turn)
    // Drop the shadow straight onto the plane that will be hit.
    const height = above.subVectors(model.position, goal).dot(normal)
    above.copy(model.position).addScaledVector(normal, -height)
    p.shade.set(
      above,
      turning.copy(turn).multiply(p.surface),
      normal,
      p.diameter * 0.55,
      height,
      this.stage.light,
      0.5 * clamp((u - 0.25) * 2, 0, 1),
    )
  }
  private land(p: Airborne, age: number, goal: Vector3, turn: Quaternion) {
    const { view } = this.stage
    const normal = across.copy(p.normal).applyQuaternion(turn)
    const surface = turning.copy(turn).multiply(p.surface)
    const depth = -goal.z
    const size = Math.max(p.diameter * 1.5, (Math.min(view.width, view.height) * 0.085 * depth) / view.focal)
    if (!p.hit) {
      p.hit = contactBurst(p.kind, p.color, p.normal.dot(p.up))
      this.stage.props.add(p.hit.root)
      p.model.visible = p.kind === 'custom'
      this.strike(p, age)
    }
    p.hit.root.position.copy(goal)
    p.hit.root.quaternion.copy(surface)
    p.hit.root.scale.setScalar(size)
    p.hit.update(age)
    const fade = clamp(6 - age, 0, 1)
    if (p.kind !== 'custom') {
      p.shade?.set(goal, surface, normal, size * 0.66, 0, this.stage.light, 0.42 * fade)
      return
    }
    // Settle on the surface with a small, damped hop.
    const scale = p.diameter * 1.25 * clamp(4 * (6 - age), 0, 1)
    const hop = 0.24 * Math.abs(Math.sin(age * 13)) * Math.exp(-age * 7)
    p.model.position.copy(goal).addScaledVector(normal, scale * (p.lift + hop))
    p.model.scale.setScalar(scale)
    p.model.quaternion
      .setFromAxisAngle(p.tumble, Math.PI * 2 * p.turns)
      .multiply(p.held)
      .slerp(p.rest, 1 - Math.exp(-age * 21))
      .premultiply(turn)
    p.shade?.set(goal, surface, normal, scale * 0.6, scale * hop, this.stage.light, 0.55 * fade)
  }
}
