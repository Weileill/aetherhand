import {
  CanvasTexture,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { Water } from '../models/water'
import { DepthCamera } from '../tracking/depth'
import { ObjectTracker } from '../tracking/objects'
import { clearSight, resolveContact, type Contact } from './contact'
import { contactBurst, projectile, type Kind } from '../models/projectiles'
import { dispose, type Studio } from '../render/studio'
import { Anchors, type Anchor } from '../tracking/anchors'
import { atDepth, clamp, flight, grip, solve, toSensor, toScreen, type Position, type Sample } from './flight'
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
  from: Position
  diameter: number
  turn: number
  initial: [number, number, number]
  duration: number
  depth: number
  lock: Anchor
  normal: Vector3
  splashed?: boolean
  hit?: ReturnType<typeof contactBurst>
}
interface Held extends Item {
  track: Sample[]
  rubbed: number
  start: number
  power: number
  spin: number
  center: Vector3
  diameter: number
  last: number
}

const front = new Vector3(0, 0, 1)
function discard(item: Item) {
  if (item.water) item.water.dispose()
  else dispose(item.model)
}
export class Throws {
  private objects = new ObjectTracker()
  private depth = new DepthCamera()
  private refraction?: CanvasTexture
  private hand?: Float32Array
  surface: Contact['surface'] = 'estimate'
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
    const { source, timeMs, hands } = frame
    this.anchors.update(source, timeMs)
    this.hand = hands[0]?.image
    if (scan) {
      this.objects.observe(source, timeMs, this.hand)
      this.depth.observe(source, timeMs, hands[0], this.held)
    }
    this.stage.depthMask.set(
      this.flying.length ? this.depth.map : undefined,
      this.stage.crop,
      this.stage.mirror,
      this.stage.view,
    )
    if (this.refraction && (this.hold?.water || this.flying.some((p) => p.water)))
      this.refraction.needsUpdate = true
  }
  stopTracking() {
    this.hand = undefined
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
  equip(kind: Kind) {
    this.cancel()
    this.dismiss()
    this.kind = kind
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
      spin: 0,
    }
    this.placeInHand(this.hold, p.time)
  }
  move(sample: Sample) {
    const h = this.hold
    if (!h) return
    const last = h.track[h.track.length - 1]
    if (sample.time <= last.time) return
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
    const end = h.track[h.track.length - 1]
    const age = Math.max(0, (now - h.start) / 1000)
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
      h.water.hold(h.center, h.diameter, h.power, clamp((now - h.last) / 1000, 0, 0.066), !!end.palm)
      h.last = Math.max(h.last, now)
    } else {
      h.model.position.copy(place)
      const rise = 1 - Math.exp(-age * 13) * Math.cos(15 * age)
      h.model.scale.setScalar(size * (0.14 + 0.86 * rise))
      h.spin = h.rubbed * 4 + age * (h.kind === 'custom' ? 0.26 : 0.82)
      h.model.rotation.set(
        -0.13 + 0.12 * Math.sin(age * 2),
        h.kind === 'custom' ? 0.53 * Math.sin(h.spin * 2) : h.spin,
        0.12 * Math.sin(h.spin),
      )
      h.diameter = h.model.scale.x
    }
    const shot = solve(h.track, this.stage.view, h.power, now)
    shot.aim = clearSight(shot.aim, this.hand, this.stage, h.center, h.diameter * 0.52)
    const contact = resolveContact(
      shot,
      h.center,
      h.diameter * 0.47,
      this.stage,
      this.depth.map,
      this.objects.detections,
    )
    this.surface = contact.surface
    return contact
  }
  release(now: number) {
    const h = this.hold
    if (!h) return false
    this.hold = undefined
    if (now - h.start < 95) {
      discard(h)
      return false
    }
    const { aim, depth, duration, spin, normal } = this.placeInHand(h, now)
    this.stage.props.add(h.model)
    const orientation = new Vector3().copy(normal)
    h.water?.release(
      h.center,
      new Vector3().copy(atDepth(aim, depth, this.stage.view)),
      duration,
      orientation,
    )
    const point = toSensor(aim, this.stage.crop, this.stage.mirror)
    const lock = this.anchors.acquire(point.x, point.y)
    if (this.flying.length >= 4) this.retire(this.flying.shift()!)
    const r = h.model.rotation
    this.flying.push({
      model: h.model,
      water: h.water,
      normal: orientation,
      kind: h.kind,
      color: h.color,
      lock,
      depth,
      duration,
      turn: spin,
      initial: [r.x, r.y % (Math.PI * 2), r.z],
      from: h.center,
      diameter: h.diameter,
      born: performance.now(),
    })
    return true
  }
  private retire(p: Airborne) {
    this.anchors.release(p.lock)
    if (p.hit) dispose(p.hit.root)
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
  update(now: number): Point | undefined {
    const { view, crop, mirror } = this.stage
    if (this.display) {
      const center = atDepth({ x: view.width * 0.5, y: view.height * 0.47 }, 0.55, view)
      this.display.position.copy(center)
      this.display.rotation.set(-0.15, Math.sin(now * 0.0016) * 0.87, 0.06)
      this.display.scale.setScalar((0.55 * Math.min(view.width, view.height) * 0.29) / view.focal)
    }
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const p = this.flying[i]
      const t = (now - p.born) / 1000
      const age = t - p.duration
      if (age >= 6) {
        this.retire(p)
        this.flying.splice(i, 1)
        continue
      }
      const goal = atDepth(toScreen(p.lock, crop, mirror), p.depth / clamp(p.lock.scale, 0.64, 1.8), view)
      if (p.water) {
        p.water.flight(t, new Vector3().copy(goal))
        if (age >= 0 && !p.splashed) {
          p.splashed = true
          if (age < 0.25 && this.stage.props.visible) this.landed('water')
        }
        continue
      }
      const impactSize = Math.max(
        p.diameter * 1.5,
        (Math.min(view.width, view.height) * 0.085 * p.depth) / view.focal,
      )
      if (age < 0) {
        const u = t / p.duration
        p.model.position.copy(flight(p.from, goal, t, p.duration))
        p.model.scale.setScalar(p.diameter)
        p.model.rotation.set(
          p.initial[0] * (1 - u) - Math.PI * 2 * u,
          p.initial[1] * (1 - u) + p.turn * u * Math.PI * 2,
          p.initial[2] * (1 - u) + p.turn * 0.34 * Math.sin(u * Math.PI),
        )
      } else {
        if (!p.hit) {
          p.hit = contactBurst(p.kind, p.color, p.normal.y)
          p.hit.root.quaternion.setFromUnitVectors(front, p.normal)
          this.stage.props.add(p.hit.root)
          p.model.visible = p.kind === 'custom'
          if (age < 0.25 && this.stage.props.visible) this.landed(p.kind)
        }
        p.hit.root.position.copy(goal)
        p.hit.root.scale.setScalar(impactSize)
        p.hit.update(age)
        if (p.kind === 'custom') {
          p.model.position.copy(goal)
          p.model.rotation.set(-0.18, 0.28 + 0.32 * Math.sin(age * 2), -0.12)
          p.model.scale.setScalar(
            impactSize * Math.min(1, 4 * (6 - age)) * (1 + 0.1 * Math.sin(age * 19) * Math.exp(-age * 4)),
          )
        }
      }
    }
    if (this.hold) return this.placeInHand(this.hold, now).aim
  }
}
