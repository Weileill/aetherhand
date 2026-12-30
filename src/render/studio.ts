import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  InstancedMesh,
  NeutralToneMapping,
  Object3D,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Texture,
  WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { cover, project, type Rect } from './layout'
import { HandMask } from './occlusion'
import { DepthMask } from './depth-mask'
import { projection, clamp, type View } from '../game/flight'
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
  private key = new DirectionalLight(0xfff6ec, 2)
  private hemi = new HemisphereLight(0xf2f7ff, 0xd7cfc9, 1.5)
  private raw: CanvasRenderingContext2D
  private probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  private lastProbe = -Infinity
  private filled = false
  private skin?: RawHand
  private fullRatio = 1
  private slow = 0
  private limited = false
  readonly props = new Group()
  readonly grasp = new Group()
  readonly depthMask = new DepthMask()
  crop!: Rect
  view!: View
  mirror = false
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly backdrop: HTMLCanvasElement,
  ) {
    this.raw = backdrop.getContext('2d', { alpha: false })!
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setClearColor(0, 0)
    this.renderer.toneMapping = NeutralToneMapping
    const room = new RoomEnvironment()
    const pmrem = new PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(room, 0.055).texture
    this.scene.environmentIntensity = 0.5
    room.dispose()
    pmrem.dispose()
    this.key.position.set(-3, 6, 4)
    const edge = new DirectionalLight(0xc8dcff, 1.1)
    edge.position.set(3, 3, -5)
    this.scene.add(this.props, this.grasp, this.depthMask.mesh, this.hand.mesh, this.key, this.hemi, edge)
    this.probe.canvas.width = 12
    this.probe.canvas.height = 8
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
    return this.limited
      ? Math.min(this.fullRatio, Math.sqrt(710000 / (this.view.width * this.view.height)))
      : this.fullRatio
  }
  private adaptLight() {
    const p = this.probe
    p.drawImage(this.backdrop, 0, 0, 12, 8)
    const data = p.getImageData(0, 0, 12, 8).data
    let r = 0,
      g = 0,
      b = 0,
      light = 0,
      centroid = 0
    for (let i = 0; i < data.length; i += 4) {
      r += data[i]
      g += data[i + 1]
      b += data[i + 2]
      const y = (data[i] + 2 * data[i + 1] + data[i + 2]) / 1020
      light += y * y
      centroid += y * y * (((i / 4) % 12) - 5.5)
    }
    const mean = (r + g + b) / 3 + 1
    const channel = (v: number) => clamp(0.6 + (0.4 * v) / mean, 0.65, 1.22)
    this.key.color.lerp(new Color(channel(r), channel(g), channel(b)), 0.28)
    this.key.position.x += 0.18 * (clamp((centroid / (light + 0.01)) * 4, -7, 7) - this.key.position.x)
    this.hemi.intensity += 0.22 * (0.72 + mean / 15000 - this.hemi.intensity)
    this.scene.environmentIntensity = 0.25 + mean / 48000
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
    this.raw.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? w : 0, 0)
    this.raw.drawImage(source, 0, 0)
    const now = performance.now()
    if (now - this.lastProbe > 280) {
      this.lastProbe = now
      this.adaptLight()
    }
  }
  frame(frame: CameraFrame, frozen: boolean) {
    if (!frozen) this.background(frame.source, frame.mirrored)
    const { width: w, height: h } = this.view
    const crop = frozen ? cover(w, h, frame.source.width, frame.source.height) : this.crop
    const hands = frame.hands.map((hd) => project(hd, crop, w, h, frame.mirrored))
    this.skin = hands[0]
    return hands
  }
  clear() {
    this.skin = undefined
    this.raw.setTransform(1, 0, 0, 1, 0, 0)
    this.raw.fillStyle = '#080f14'
    this.raw.fillRect(0, 0, this.backdrop.width, this.backdrop.height)
    this.render(false)
  }
  render(gripping: boolean, dt = 0) {
    if (!this.props.visible || (!this.props.children.length && !this.grasp.children.length)) {
      if (this.filled) this.renderer.clear()
      this.filled = false
      return
    }
    if (dt) {
      this.slow = dt > 45 ? Math.max(0, this.slow) + 1 : dt < 21 ? Math.min(0, this.slow) - 1 : 0
      if ((!this.limited && this.slow > 6) || (this.limited && this.slow < -240)) {
        this.limited = !this.limited
        this.slow = 0
        this.renderer.setPixelRatio(this.ratio())
      }
    }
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
    this.filled = true
  }
  composite(c: CanvasRenderingContext2D, ink: HTMLCanvasElement) {
    const { width, height } = c.canvas
    const { x, y, w, h } = this.crop
    c.setTransform(width / this.view.width, 0, 0, height / this.view.height, 0, 0)
    c.drawImage(this.backdrop, x, y, w, h)
    c.resetTransform()
    if (this.props.visible && (this.props.children.length || this.grasp.children.length))
      c.drawImage(this.canvas, 0, 0, width, height)
    c.drawImage(ink, 0, 0, width, height)
  }
  capture(ink: HTMLCanvasElement, gripping: boolean) {
    const out = document.createElement('canvas')
    out.width = this.view.width * this.fullRatio
    out.height = this.view.height * this.fullRatio
    const ratio = this.renderer.getPixelRatio()
    if (ratio !== this.fullRatio) this.renderer.setPixelRatio(this.fullRatio)
    try {
      this.render(gripping)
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
