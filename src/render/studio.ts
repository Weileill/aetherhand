import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  InstancedMesh,
  NeutralToneMapping,
  Object3D,
  PerspectiveCamera,
  Scene,
  Texture,
  Vector3,
  WebGLRenderer,
} from 'three'
import { cover, project, type Rect } from './layout'
import { HandMask } from './occlusion'
import { DepthMask } from './depth-mask'
import { Ambient } from './ambient'
import { Glow } from './glow'
import { Domain } from './domain'
import { Quality } from './quality'
import { remember } from '../storage'
import { projection, type View } from '../game/flight'
import type { CameraFrame, RawHand } from '../types'

export function dispose(object: Object3D) {
  const disposed = new Set<unknown>()
  object.traverse((m) => {
    if (!(m instanceof Mesh)) return
    if (m instanceof InstancedMesh) m.dispose()
    if (!disposed.has(m.geometry)) {
      m.geometry.dispose()
      disposed.add(m.geometry)
    }
    for (const material of Array.isArray(m.material) ? m.material : [m.material]) {
      if (disposed.has(material)) continue
      for (const value of Object.values(material))
        if (value instanceof Texture && !disposed.has(value)) {
          value.dispose()
          disposed.add(value)
        }
      material.dispose()
      disposed.add(material)
    }
  })
  object.removeFromParent()
}

/** A transparent 3D pass above an unfiltered, synchronized camera image.
 * The source stays at its native resolution regardless of WebGL pixel budget. */
export class Studio {
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(48, 1, 0.025, 18)
  private hand = new HandMask()
  private key = new DirectionalLight(0xffffff, 2)
  private rim = new DirectionalLight(0xffffff, 0.6)
  private hemi = new HemisphereLight(0xffffff, 0xffffff, 0.3)
  private raw: CanvasRenderingContext2D
  private ambient: Ambient
  private glow = new Glow()
  private domain?: Domain
  get immersed() {
    return !!this.domain?.visible
  }
  get expanded() {
    return !!this.domain?.open
  }
  prepareDomain() {
    if (!this.domain) {
      this.domain = new Domain()
      this.domain.prepare(this.renderer)
    }
    return this.domain
  }
  private lastProbe = -Infinity
  private reflected = -Infinity
  private readonly warmed = new Map<string, Object3D>()
  readonly blank = new Texture()
  readonly quality: Quality
  private filled = false
  private skin?: RawHand
  private fullRatio = 1
  readonly props = new Group()
  readonly grasp = new Group()
  readonly depthMask = new DepthMask()
  /** Opposite of gravity and direction of the main light, in scene axes. */
  readonly up = new Vector3(0, 1, 0)
  readonly light = new Vector3(-0.4, 0.82, 0.4)
  crop!: Rect
  view!: View
  mirror = false
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly backdrop: HTMLCanvasElement,
    tier: number,
  ) {
    this.quality = new Quality(tier)
    this.raw = backdrop.getContext('2d', { alpha: false })!
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setClearColor(0, 0)
    this.renderer.toneMapping = NeutralToneMapping
    this.ambient = new Ambient(this.renderer)
    this.scene.environment = this.ambient.reflect(this.up, 1)
    this.rim.position.set(3, 3, -5)
    this.scene.add(this.props, this.grasp, this.depthMask.mesh, this.hand.mesh, this.key, this.hemi, this.rim)
    this.resize()
  }
  resize() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    this.crop = cover(w, h, this.backdrop.width, this.backdrop.height)
    this.view = projection(w, h, this.crop)
    this.camera.aspect = w / h
    this.camera.fov = (Math.atan(h / (2 * this.view.focal)) * 360) / Math.PI
    this.camera.updateProjectionMatrix()
    this.fullRatio = Math.min(devicePixelRatio, 2, Math.sqrt(3400000 / (w * h)))
    this.renderer.setPixelRatio(this.ratio())
    this.renderer.setSize(w, h, false)
    this.skin = undefined
    this.filled = false
  }
  private ratio() {
    const share = [1, 0.64, 0.4, 0.25][this.quality.level]
    return Math.max(Math.min(this.fullRatio, 0.8), this.fullRatio * Math.sqrt(share))
  }
  private adaptLight(now: number) {
    const { ambient, up, light, quality } = this
    const { gain, level } = ambient.measure(this.backdrop, up, light)
    this.key.color.copy(ambient.key)
    this.key.position.copy(light)
    this.key.intensity = 0.9 + 3.2 * level
    this.rim.color.copy(ambient.mean).multiplyScalar(1 / Math.max(0.05, level))
    this.rim.intensity = 0.25 + 1.4 * level
    this.hemi.color.copy(this.rim.color)
    this.hemi.groundColor.copy(this.rim.color).multiplyScalar(0.6)
    this.hemi.intensity = 0.2 + 0.7 * level
    if (now - this.reflected < (quality.level > 1 ? 8000 : 2000)) return
    this.reflected = now
    ambient.reflect(up, gain)
  }
  /** Compile the materials of an object ahead of time. The object itself is
   * kept, as programs are deleted together with their last material. */
  warm(name: string, create: () => Object3D) {
    if (this.warmed.has(name)) return
    const object = create()
    this.warmed.set(name, object)
    this.renderer.compileAsync(object, this.camera, this.scene).catch(() => {})
  }
  background(source: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement, mirror = false) {
    const w =
      source instanceof HTMLVideoElement
        ? source.videoWidth
        : source instanceof HTMLImageElement
          ? source.naturalWidth
          : source.width
    const h =
      source instanceof HTMLVideoElement
        ? source.videoHeight
        : source instanceof HTMLImageElement
          ? source.naturalHeight
          : source.height
    if (!w || !h) return
    this.mirror = mirror
    if (w !== this.backdrop.width || h !== this.backdrop.height) {
      this.backdrop.width = w
      this.backdrop.height = h
      this.resize()
    }
    if (this.domain?.covers && this.domain.open) return
    this.raw.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? w : 0, 0)
    this.raw.drawImage(source, 0, 0)
    const now = performance.now()
    if (!this.domain?.covers && now - this.lastProbe > 280) {
      this.lastProbe = now
      this.adaptLight(now)
    }
  }
  frame(frame: CameraFrame, frozen: boolean) {
    if (!frozen) this.background(frame.source, frame.mirrored)
    const { width: w, height: h } = this.view
    const crop = frozen ? cover(w, h, frame.source.width, frame.source.height) : this.crop
    const hands = frame.hands.map((hd) => project(hd, crop, w, h, frame.mirrored))
    this.skin = hands[0]
    this.domain?.frame(frame)
    return hands
  }
  clear() {
    this.domain?.reset()
    this.lastProbe = this.reflected = -Infinity
    this.ambient.reset()
    this.skin = undefined
    this.raw.setTransform(1, 0, 0, 1, 0, 0)
    this.raw.fillStyle = '#080f14'
    this.raw.fillRect(0, 0, this.backdrop.width, this.backdrop.height)
    this.render(false)
  }
  render(gripping: boolean, dt = 0, capture = false) {
    const now = performance.now()
    if (this.immersed) this.domain!.advance(now)
    const objects =
      !this.domain?.covers &&
      this.props.visible &&
      !!(this.props.children.length || this.grasp.children.length)
    if (!objects && !this.immersed) {
      if (this.filled) this.renderer.clear()
      this.filled = false
      return
    }
    if (dt && this.quality.sample(dt)) {
      remember('quality', String(this.quality.level))
      this.renderer.setPixelRatio(this.ratio())
    }
    if (objects) this.drawObjects(gripping)
    if (this.immersed) this.domain!.draw(this.renderer, this.view, now, this.quality.level, objects, capture)
    this.filled = true
  }
  private drawObjects(gripping: boolean) {
    // A held object sits in front of the palm, while older splashes
    // stay behind the whole hand. Only run two passes if both exist.
    const drawingWorld = !!this.props.children.length
    if (drawingWorld) {
      this.grasp.visible = false
      this.hand.set(this.skin, this.view, false)
      this.renderer.render(this.scene, this.camera)
      this.grasp.visible = true
    }
    if (this.grasp.children.length) {
      const mask = this.depthMask.mesh
      const visible = mask.visible
      mask.visible = false
      this.props.visible = false
      this.hand.set(this.skin, this.view, gripping)
      if (drawingWorld) {
        this.renderer.autoClear = false
        this.renderer.clearDepth()
      }
      this.renderer.render(this.scene, this.camera)
      this.renderer.autoClear = true
      this.props.visible = true
      mask.visible = visible
    }
    if (!this.quality.level) this.glow.apply(this.renderer)
  }
  composite(c: CanvasRenderingContext2D, ink: HTMLCanvasElement) {
    const { width, height } = c.canvas
    const { x, y, w, h } = this.crop
    c.setTransform(width / this.view.width, 0, 0, height / this.view.height, 0, 0)
    c.drawImage(this.backdrop, x, y, w, h)
    c.resetTransform()
    if (this.immersed || (this.props.visible && (this.props.children.length || this.grasp.children.length)))
      c.drawImage(this.canvas, 0, 0, width, height)
    if (!this.immersed) c.drawImage(ink, 0, 0, width, height)
  }
  capture(ink: HTMLCanvasElement, gripping: boolean) {
    const out = document.createElement('canvas')
    out.width = this.view.width * this.fullRatio
    out.height = this.view.height * this.fullRatio
    const ratio = this.renderer.getPixelRatio()
    if (ratio !== this.fullRatio) this.renderer.setPixelRatio(this.fullRatio)
    try {
      this.render(gripping, 0, true)
      this.composite(out.getContext('2d')!, ink)
    } finally {
      if (ratio !== this.fullRatio) {
        this.renderer.setPixelRatio(ratio)
        this.render(gripping)
      }
    }
    return out
  }
}
