import {
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RepeatWrapping,
  ShaderMaterial,
  Vector2,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import orbit from './orbit.glsl?raw'
import shoreVertex from './shore.vert.glsl?raw'
import shoreFragment from './shore.frag.glsl?raw'
import threshold from './threshold.glsl?raw'
import type { Point, CameraFrame } from '../types'
import type { View } from '../game/flight'
import { HandMatte } from './matte'

const screenVertex = 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }'

// Periodic value noise and a ridged variant, built once. Sharing these
// octaves across sky, plasma and ground saves work on mobile GPUs.
function noise() {
  const n = 512,
    data = new Uint8Array(n * n * 4)
  let seed = 917213
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed >>> 24
  }
  const lattice = Uint8Array.from({ length: n * n }, random)
  for (let period = 4; period <= n; period *= 2) {
    const step = n / period,
      weight = 0.392 * (period / 4) ** -0.64
    for (let y = 0; y < n; y++) {
      const yi = ((y / step) | 0) * n,
        next = (yi + n) % (period * n)
      const f = (y % step) / step,
        t = f * f * (3 - 2 * f)
      for (let x = 0; x < n; x++) {
        const j = (x / step) | 0,
          k = (j + 1) % period
        const a = (1 - t) * lattice[yi + j] + t * lattice[next + j]
        const b = (1 - t) * lattice[yi + k] + t * lattice[next + k]
        const u = (x % step) / step
        const v = a + (b - a) * u * u * (3 - 2 * u)
        const offset = 4 * (x + y * n)
        data[offset] = Math.min(255, data[offset] + v * weight)
        data[offset + 1] = Math.min(255, data[offset + 1] + (255 - Math.abs(v * 2 - 255)) * weight)
      }
    }
  }
  const tex = new DataTexture(data, n, n)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.magFilter = LinearFilter
  tex.minFilter = LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

const clamp = (x: number) => Math.min(1, Math.max(0, x))
export class Domain {
  private camera = new OrthographicCamera()
  private world = new Group()
  private target = new WebGLRenderTarget(1, 1)
  private matte = new HandMatte()
  private uniforms = {
    size: { value: new Vector2() },
    horizon: { value: 0 },
    radius: { value: 0 },
    clock: { value: 0 },
    approach: { value: 0 },
    origin: { value: new Vector2(0.5, 0.5) },
    progress: { value: 0 },
    field: { value: noise() },
    scene: { value: this.target.texture },
    hand: { value: 0 },
    soft: { value: 0 },
    crop: { value: new Vector4() },
    mirror: { value: 0 },
    cameraFrame: { value: this.matte.camera },
    guide: { value: this.matte.guide },
    texel: { value: new Vector2() },
  }
  private overlay: Mesh
  private from = 0
  private start = 0
  private duration = 1
  private last = -Infinity
  private born = 0
  private amount = 0
  private reduced = false
  open = false
  get visible() {
    return this.open || this.amount > 0
  }
  get covers() {
    return this.amount >= 1
  }

  constructor() {
    const uniforms = this.uniforms
    const plane = new PlaneGeometry(2, 2)
    const sky = new Mesh(
      plane,
      new ShaderMaterial({
        uniforms,
        vertexShader: screenVertex,
        fragmentShader: orbit,
        depthTest: false,
        depthWrite: false,
      }),
    )
    const shore = new Mesh(
      new PlaneGeometry(1, 1, 144, 184),
      new ShaderMaterial({
        uniforms,
        vertexShader: shoreVertex,
        fragmentShader: shoreFragment,
        side: DoubleSide,
      }),
    )
    this.overlay = new Mesh(
      plane,
      new ShaderMaterial({
        uniforms,
        vertexShader: screenVertex,
        fragmentShader: threshold,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    )
    sky.frustumCulled = shore.frustumCulled = this.overlay.frustumCulled = false
    sky.renderOrder = -1
    this.world.add(sky, shore)
  }
  prepare(renderer: WebGLRenderer) {
    void renderer.compileAsync(this.world, this.camera).catch(() => {})
    void renderer.compileAsync(this.overlay, this.camera).catch(() => {})
  }
  toggle(t: number, origin: Point) {
    if (!this.visible) this.born = t
    this.start = t
    this.from = this.amount
    this.open = !this.open
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.duration =
      (this.reduced ? 300 : this.open ? 1250 : 890) * (this.open ? 1 - this.amount : this.amount)
    if (this.from === 0 || this.from === 1) this.uniforms.origin.value.set(origin.x, 1 - origin.y)
    this.last = -Infinity
  }
  reset() {
    this.amount = 0
    this.open = false
    this.matte.clear()
    this.target.dispose()
    this.last = -Infinity
  }
  frame(frame: CameraFrame) {
    if (this.visible) this.matte.frame(frame)
  }
  advance(now: number) {
    const t = clamp((now - this.start) / Math.max(1, this.duration))
    this.amount = this.from + ((this.open ? 1 : 0) - this.from) * t * t * (3 - 2 * t)
    if (!this.visible) this.matte.reset()
  }
  draw(
    renderer: WebGLRenderer,
    view: View,
    now: number,
    tier: number,
    background: boolean,
    capture: boolean,
  ) {
    const { width: w, height: h } = view
    const u = this.uniforms
    const short = Math.min(w, h)
    const portrait = clamp(2 * (h / w - 0.86))
    const budget = capture ? 1800000 : [850000, 560000, 320000, 190000][tier]
    const scale = Math.min(renderer.getPixelRatio(), Math.sqrt(budget / (w * h)))
    const width = Math.max(1, Math.round(w * scale)),
      height = Math.max(1, Math.round(h * scale))
    if (this.target.width !== width || this.target.height !== height) {
      this.target.setSize(width, height)
      this.last = -Infinity
    }
    u.size.value.set(w, h)
    u.horizon.value = 0.582 + 0.129 * portrait
    u.radius.value = short * (0.169 - 0.009 * portrait)
    u.soft.value = this.reduced ? 1 : 0
    u.progress.value = this.amount
    u.approach.value = this.reduced ? 0 : (1 - this.amount) ** 2
    u.clock.value = Math.max(0, now - this.born) * 0.001 * (this.reduced ? 0.08 : 1)
    if (capture || now - this.last >= (this.covers ? (tier >= 2 ? 48 : 31) : 15)) {
      renderer.setRenderTarget(this.target)
      renderer.render(this.world, this.camera)
      renderer.setRenderTarget(null)
      this.last = now
    }
    u.hand.value = this.matte.opacity(now)
    if (u.hand.value > 0) {
      const { x, y, w: width, h: height } = this.matte.rect(w, h)
      u.crop.value.set(x, y, width, height)
      u.mirror.value = this.matte.mirrored ? 1 : 0
      u.texel.value.set(1 / this.matte.guide.image.width, 1 / this.matte.guide.image.height)
    }
    renderer.autoClear = !background
    renderer.render(this.overlay, this.camera)
    renderer.autoClear = true
  }
}
