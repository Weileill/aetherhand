import {
  AdditiveBlending,
  Camera,
  CanvasTexture,
  LinearFilter,
  Scene,
  ShaderMaterial,
  TextureLoader,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three'
import background from '../../effects/cut/background.glsl?raw'
import { Rifts } from '../../effects/cut'
import { Lightning } from '../../effects/lightning'
import shield from '../../effects/shield'
import orb from '../../effects/orb'
import sigil from '../../effects/sigil'
import type { CameraFrame, Point, Spell } from '../types'
import type { GestureState } from '../gesture'
import { Preview, cover, project, type Rect } from './layout'
import { plane, squareShader, vertexShader } from './material'
import { Particles } from './particles'
import { Quality } from './quality'
import { Shards } from './shards'
import holo from '../../effects/menu/halo.glsl?raw'

const cyan = [0.08, 0.55, 1]
const gold = [1, 0.87, 0.51]
const violet = [0.56, 0.38, 1]
const ice = [0.16, 0.89, 1]
const white = [1, 1, 1]
const shaders = { shield, orb, sigil }
type Magic = keyof typeof shaders
type Active = Magic | 'lightning'
const putRect = (v: Vector4, r: Rect) => v.set(r.x, r.y, r.w, r.h)

export class Stage {
  private readonly gfx: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new Camera()
  private readonly view = new Vector2()
  private readonly loader = new TextureLoader()
  private readonly rifts = new Rifts()
  private readonly arcs = new Lightning(this.view)
  private readonly dust = new Particles(this.view)
  private readonly shards = new Shards(this.view)
  private readonly haloUniforms = {
    uView: { value: this.view },
    uTime: { value: 0 },
    uLevel: { value: 0 },
    uDiameter: { value: 0 },
    uCenter: { value: new Vector2() },
  }
  private readonly halo = plane(
    new ShaderMaterial({
      vertexShader: squareShader,
      fragmentShader: holo,
      uniforms: this.haloUniforms,
      transparent: true,
      blending: AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    }),
    3,
  )
  private readonly pulse = new Vector4(0, 0, 2, 0)
  private readonly center = new Vector2()
  private readonly crop = new Vector4()
  private readonly hand = new Vector4()
  private readonly landscape = new Vector4()
  private readonly impact = new Vector2(-1, -1)
  private readonly layers = {
    uView: { value: this.view },
    uSky: { value: this.loader.load('./art/sky.webp') },
    uVoid: { value: this.loader.load('./art/rift.webp') },
    uGlove: { value: this.loader.load('./art/gauntlet.webp') },
    uCamera: { value: null as CanvasTexture | null },
    uHand: { value: this.hand },
    uCrop: { value: this.crop },
    uLandscape: { value: this.landscape },
    uLive: { value: 0 },
    uMirror: { value: 0 },
    uHandAlpha: { value: 0 },
    uTime: { value: 0 },
    uSoft: { value: 0 },
    uLines: { value: this.rifts.lines },
    uAges: { value: this.rifts.ages },
    uForces: { value: this.rifts.forces },
    uPulse: { value: this.pulse },
    uTint: { value: cyan },
  }
  private readonly uniform = {
    uView: { value: this.view },
    uCenter: { value: this.center },
    uDiameter: { value: 0 },
    uImpact: { value: this.impact },
    uHitAge: { value: 20 },
    uTime: { value: 0 },
    uPower: { value: 1 },
    uLayers: { value: 1 },
    uSoft: this.layers.uSoft,
    uRelease: { value: 0 },
    uColor: { value: new Vector3() },
    uAlpha: { value: 1 },
  }
  private readonly planes = new Map<Magic, ReturnType<typeof plane>>()
  private active: Active | null = null
  private power = 1
  private age = 0
  private fade = 0
  private releaseAge = -1
  private crush = false
  private diameter = 0
  private time = 0
  private particleDebt = 0
  private lastTint = cyan
  private lastTips: Point[] = []
  private lastSpan = 0
  private lastFrame: CameraFrame | null = null
  readonly preview = new Preview()
  readonly quality = new Quality()
  soft = false
  orbTint = [1, 0.42, 0.11]

  constructor(canvas: HTMLCanvasElement) {
    this.gfx = new WebGLRenderer({
      canvas,
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    })
    this.scene.add(
      plane(
        new ShaderMaterial({
          uniforms: this.layers,
          vertexShader,
          fragmentShader: background,
          depthTest: false,
          depthWrite: false,
        }),
        0,
      ),
    )
    this.scene.add(
      this.arcs.rays.mesh,
      this.arcs.lights.mesh,
      this.dust.batch.mesh,
      this.shards.batch.mesh,
      this.halo,
    )
    for (const key of Object.keys(shaders) as Magic[]) {
      const source = shaders[key].replace(/void main\s*\(\s*\)/, 'void effect()')
      const mesh = plane(
        new ShaderMaterial({
          uniforms: this.uniform,
          vertexShader: squareShader,
          fragmentShader: source + '\nuniform float uAlpha;\nvoid main(){effect();gl_FragColor*=uAlpha;}',
          depthTest: false,
          depthWrite: false,
          transparent: true,
          premultipliedAlpha: true,
        }),
        2,
      )
      mesh.visible = false
      this.scene.add(mesh)
      this.planes.set(key, mesh)
    }
    this.resize()
  }

  resize() {
    const w = innerWidth,
      h = innerHeight
    this.view.set(w, h)
    this.gfx.setPixelRatio(this.quality.ratio)
    this.gfx.setSize(w, h, false)
    const backdrop = cover(w, h, 1672, 941)
    if (h >= w * 1.08) backdrop.x = (w - backdrop.w) * 0.868
    putRect(this.landscape, backdrop)
    if (this.lastFrame)
      putRect(this.crop, cover(w, h, this.lastFrame.source.width, this.lastFrame.source.height))
    this.preview.layout(w, h, 0, true)
  }

  frame(frame: CameraFrame) {
    const { source, mirrored, hands } = frame
    const { x: w, y: h } = this.view
    const rect = cover(w, h, source.width, source.height)
    putRect(this.crop, rect)
    const tex = this.layers.uCamera
    if (!tex.value || tex.value.image.width !== source.width || tex.value.image.height !== source.height) {
      tex.value?.dispose()
      tex.value = new CanvasTexture(source)
      tex.value.generateMipmaps = false
      tex.value.minFilter = LinearFilter
    }
    tex.value.image = source
    tex.value.needsUpdate = true
    this.layers.uMirror.value = +mirrored
    this.lastFrame = frame
    return hands.map((hand) => project(hand, rect, w, h, mirrored))
  }

  endCamera() {
    this.layers.uCamera.value?.dispose()
    this.layers.uCamera.value = null
    this.lastFrame = null
    this.clear()
  }
  clear() {
    this.active = null
    this.releaseAge = -1
    this.fade = 0
    this.pulse.z = 2
    this.rifts.clear()
    this.dust.clear()
    this.shards.clear()
    this.haloUniforms.uLevel.value = 0
    this.layers.uHandAlpha.value = 0
    this.impact.set(-1, -1)
  }
  cut(from: Point, to: Point, power = 1) {
    this.rifts.push(from, to, power)
    const dx = to.x - from.x,
      dy = to.y - from.y
    const length = Math.max(1, Math.hypot(dx, dy))
    const extent = Math.max(this.view.x, this.view.y)
    const p = { x: 0, y: 0 }
    for (let i = -50; i < 50; i++) {
      const k = (i * 0.013 * extent) / length
      p.x = (from.x + to.x) / 2 + dx * k
      p.y = (from.y + to.y) / 2 + dy * k
      this.dust.burst(p, 4, 3, 210 * power, 0.94, 64)
      this.shards.scatter(p, 1, 18, 300 * power)
    }
    this.lastTint = violet
  }
  hit(p: Point) {
    if (this.active !== 'shield') return
    const u = 0.5 + (p.x - this.center.x) / this.diameter
    const v = 0.5 - (p.y - this.center.y) / this.diameter
    if (Math.hypot(u - 0.5, v - 0.5) > 0.36) return
    this.impact.set(u, v)
    this.uniform.uHitAge.value = 0
    this.dust.burst(p, 48, 7, 235, 0.57)
    this.shards.scatter(p, 12, 15, 230)
  }
  release(crush = false) {
    if (!this.active || this.releaseAge >= 0) return
    this.crush = crush
    this.releaseAge = 0
    this.pulse.set(this.center.x, this.center.y, 0, this.soft ? 0.28 : this.power)
    this.dust.burst(this.center, this.soft ? 80 : 360, this.diameter * 0.091, 840 * this.power, 1.1)
    this.shards.scatter(this.center, 76, 16, 860 * this.power)
  }

  private drawMenu(open: boolean, dt: number, live: boolean) {
    const u = this.haloUniforms
    const c = u.uCenter.value
    const { x: w, y: h } = this.view
    const portrait = h >= w * 1.08
    c.set(w * (live || portrait ? 0.5 : 0.656), h * (live ? 0.45 : portrait ? 0.29 : 0.42))
    const size = live ? Math.min(510, w * 0.92) : portrait ? Math.min(460, w * 0.92) : Math.min(470, w * 0.42)
    u.uDiameter.value = Math.min(h * (portrait ? 0.61 : 0.91), size * 1.48)
    const last = u.uLevel.value
    u.uLevel.value = Math.max(0, Math.min(1, last + (open ? dt * 2.7 : -dt * 3.3)))
    u.uTime.value = this.time
    this.halo.visible = u.uLevel.value > 0
    if (open && !last) {
      this.dust.burst(c, 94, 9, size, 0.6, 0)
      this.lastTint = cyan
    } else if (!open && last === 1) {
      for (let i = 0; i < 64; i++) {
        this.shards.scatter(
          { x: c.x + (Math.random() - 0.5) * size, y: c.y + (Math.random() - 0.5) * size * 0.45 },
          1,
          26,
          190,
        )
      }
    }
  }

  draw(dt: number, demo: Spell | null, state: GestureState | null, menuOpen: boolean, recording: boolean) {
    if (!recording && this.quality.sample(dt)) this.resize()
    dt = Math.min(dt, 0.1)
    this.time += dt
    const { x: w, y: h } = this.view
    const short = Math.min(w, h)
    const pv = this.preview
    if (demo) pv.layout(w, h, dt, this.soft)
    const live = demo === null && this.lastFrame !== null
    const requested = demo ?? state?.active
    const active =
      requested === 'lightning' || requested === 'sigil' || requested === 'orb' || requested === 'shield'
        ? requested
        : null
    const hand = demo === 'lightning' || demo === 'shield'
    const u = this.layers
    u.uTime.value = this.time
    u.uLive.value = +live
    u.uSoft.value = +this.soft
    u.uHandAlpha.value += (Number(hand) - u.uHandAlpha.value) * Math.min(1, dt * 8)
    putRect(this.hand, pv.rect)
    this.rifts.ages.addScalar(dt)
    this.pulse.z += dt * 1.36
    this.uniform.uHitAge.value += dt
    if (this.releaseAge >= 0) {
      this.releaseAge += dt / 0.85
      if (this.releaseAge >= 1) {
        this.releaseAge = -1
        this.active = null
      }
    }
    const releasing = this.releaseAge >= 0
    if (active && (!releasing || active !== this.active)) {
      const point = demo ? pv.center : state!.center
      const span = demo ? pv.palmSize : state!.palmSize
      if (active !== this.active) {
        this.age = 0
        this.releaseAge = -1
        this.active = active
        this.impact.set(-1, -1)
        this.uniform.uLayers.value = 1
        this.fade = 0
        this.dust.burst(point, 80, span * 0.37, span * 2.1, 0.6)
      }
      this.fade = Math.min(1, this.fade + dt * 7)
      this.center.set(point.x, point.y)
      this.lastSpan = span
      this.lastTips = demo ? pv.points : state!.points
      this.power = demo ? Math.min(1, 0.15 + this.age * 0.82) : state!.power
      const layerCount = demo ? Math.min(3, 1 + Math.floor(this.age * 1.45)) : state!.layers
      this.uniform.uLayers.value = Math.min(layerCount, this.uniform.uLayers.value + dt * 4.5)
      const radius = demo
        ? pv.size
        : active === 'sigil'
          ? state!.radius
          : Math.max(46, Math.min(short * 0.41, span * 1.94))
      this.diameter = radius * (active === 'orb' ? 2.17 : demo && active === 'sigil' ? 2.76 : 3.15)
      this.lastTint =
        active === 'orb' ? this.orbTint : active === 'sigil' ? gold : active === 'shield' ? ice : cyan
    } else if (!releasing) {
      this.fade = Math.max(0, this.fade - dt * 5.5)
      if (this.fade === 0) this.active = null
    }
    this.age += dt
    const a = this.active,
      tint = this.lastTint
    u.uTint.value = tint
    const uniforms = this.uniform
    const rel = Math.max(0, this.releaseAge)
    uniforms.uDiameter.value =
      this.diameter *
      (this.crush && rel > 0 ? 1 - 0.78 * Math.sin(Math.min(1, rel * 2.6) * Math.PI) : 1 + rel * 1.86)
    uniforms.uTime.value = this.age
    uniforms.uPower.value = this.power
    uniforms.uRelease.value = rel
    uniforms.uColor.value.fromArray(tint)
    uniforms.uAlpha.value = this.fade
    for (const [key, mesh] of this.planes) mesh.visible = a === key
    if (a === 'lightning' && this.lastTips.length >= 21) {
      this.arcs.draw(this.lastTips, this.lastSpan, this.time, this.fade * (1 - rel), this.soft)
      this.particleDebt += dt * 43
      const count = Math.floor(this.particleDebt)
      this.particleDebt -= count
      for (let i = 4; i <= 20; i += 4)
        this.dust.burst(this.lastTips[i], count, this.lastSpan * 0.03, this.lastSpan * 1.94, 0.69, 34)
    }
    if (!demo && state?.stroke.length) this.arcs.stroke(state.stroke, 1)
    this.arcs.flush(!demo && state?.stroke.length ? gold : tint)
    this.dust.step(
      dt,
      this.time,
      w,
      h,
      a || this.rifts.ages.x < 1.6 ? tint : demo ? cyan : white,
      this.soft,
      !!demo,
      (a === 'orb' || a === 'sigil') && !releasing ? this.center : null,
      this.diameter * 0.41,
    )
    this.drawMenu(menuOpen, dt, live)
    this.shards.draw(dt, tint, this.soft)
    this.gfx.render(this.scene, this.camera)
  }
}
