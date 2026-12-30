import {
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  LinearFilter,
  Mesh,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Raycaster,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  VSMShadowMap,
  WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { CameraFrame, Point } from '../types'
import { cover, project } from './layout'

const groundShader = `
varying vec3 world;
void main(){
  float d=length(world.xz);
  vec2 cells=world.xz/.42;
  vec2 delta=fract(cells+.5)-.5;
  float aa=max(.002,fwidth(cells.x)*.72);
  float dotGrid=1.-smoothstep(.018-aa,.018+aa,length(delta));
  float field=(1.-smoothstep(3.,9.,d))*.135;
  vec3 paper=mix(vec3(.981,.978,.96),vec3(.919,.915,.894),smoothstep(1.,14.,length(world.xz+vec2(1.,1.))));
  gl_FragColor=vec4(paper-vec3(dotGrid*field),1.);
}`

const quad = new PlaneGeometry(1, 1)
function plane<T extends ShaderMaterial | ShadowMaterial>(material: T, size: number, y: number) {
  const mesh = new Mesh(quad, material)
  mesh.rotation.x = -Math.PI * 0.5
  mesh.scale.setScalar(size)
  mesh.position.y = y
  return mesh
}

export function contact(width: number, depth: number, opacity: number) {
  const mat = new ShaderMaterial({
    vertexShader: `varying vec2 v;
      void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 v;
      uniform float opacity;
      void main(){vec2 c=(v-.5)*2.;float r=dot(c,c);
        float strength=exp(-r*4.)*.56+exp(-r*14.)*.6;
        gl_FragColor=vec4(.19,.13,.08,strength*opacity*(1.-smoothstep(.55,1.,r)));}`,
    uniforms: { opacity: { value: opacity } },
    transparent: true,
    depthWrite: false,
  })
  const mesh = plane(mat, 1, 0.004)
  mesh.scale.set(width, depth, 1)
  mesh.renderOrder = 2
  return mesh
}

export class Studio {
  readonly renderer: WebGLRenderer
  readonly scene = new Scene()
  readonly props = new Group()
  readonly camera = new PerspectiveCamera(31, 1, 0.1, 120)
  readonly ray = new Raycaster()
  readonly cursor = new Vector2()
  readonly paper = plane(
    new ShaderMaterial({
      vertexShader: `varying vec3 world;
      void main(){world=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}`,
      fragmentShader: groundShader,
    }),
    170,
    -0.008,
  )
  private texture?: CanvasTexture
  private visible = true
  private load = 0
  private detail = 0
  private fullRatio = 1
  private readonly empty = new Color('#f7f6f1')
  private readonly deskColor = new Color('#eeece7')
  private readonly shadow = plane(
    new ShadowMaterial({ color: 0x312921, opacity: 0.2, depthWrite: false }),
    60,
    0,
  )

  readonly w = () => this.renderer.domElement.clientWidth
  readonly h = () => this.renderer.domElement.clientHeight
  portrait = false

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    })
    this.renderer.toneMapping = NeutralToneMapping
    this.renderer.shadowMap.enabled = true
    const soft =
      this.renderer.extensions.has('EXT_color_buffer_float') && !matchMedia('(pointer: coarse)').matches
    this.renderer.shadowMap.type = soft ? VSMShadowMap : PCFShadowMap
    const room = new RoomEnvironment()
    const pmrem = new PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(room, 0.04).texture
    this.scene.environmentIntensity = 0.4
    pmrem.dispose()
    room.dispose()
    const key = new DirectionalLight('#fff6ec', 1.7)
    key.position.set(-4.6, 9, 5.1)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    Object.assign(key.shadow.camera, { near: 1, far: 26, left: -7, right: 7, top: 7, bottom: -7 })
    key.shadow.camera.updateProjectionMatrix()
    key.shadow.normalBias = 0.019
    key.shadow.bias = -0.00025
    key.shadow.radius = soft ? 13 : 5
    key.shadow.blurSamples = 10
    const rim = new DirectionalLight('#fffaf1', 0.65)
    rim.position.set(4, 6, -6)
    this.shadow.receiveShadow = true
    this.shadow.renderOrder = 1
    this.scene.add(
      this.props,
      this.paper,
      this.shadow,
      key,
      rim,
      new HemisphereLight('#fffdfa', '#eadcd0', 0.63),
    )
    this.scene.background = this.deskColor

    this.resize()
  }

  resize() {
    const w = this.w(),
      h = this.h()
    this.portrait = w / h < 0.92
    this.fullRatio = Math.min(devicePixelRatio, 2, Math.sqrt(3400000 / (w * h)))
    this.adjustResolution()
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    const height = this.portrait ? Math.max(8, (6.15 * h) / w) : Math.max(7.6, (10.15 * h) / w)
    const distance = height / (2 * Math.tan((this.camera.fov * Math.PI) / 360))
    const angle = this.portrait ? 0.52 : 0.422
    this.camera.position.set(0, 0.78 + distance * Math.sin(angle), distance * Math.cos(angle))
    this.camera.lookAt(0, 0.78, 0)
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
    if (this.texture) this.fit(this.texture)
  }
  private adjustResolution() {
    const budget = [3400000, 1150000, 430000][this.visible ? this.detail : 0]
    const ratio = Math.min(this.fullRatio, Math.sqrt(budget / (this.w() * this.h())))
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio)
  }

  // React to sustained frame time instead of assuming that every desktop has a fast GPU.
  // Keep the 2D ink and camera photographs independent of the 3D render budget.
  adapt(ms: number) {
    if (ms > 42) this.load = Math.max(0, this.load) + (ms > 80 ? 2 : 1)
    else if (ms < 20) this.load = Math.min(0, this.load) - 1
    else this.load = 0
    if (this.load < 8 && this.load > -360) return
    const next = Math.min(2, Math.max(0, this.detail + (this.load > 0 ? 1 : -1)))
    this.load = 0
    if (next === this.detail) return
    this.detail = next
    this.renderer.shadowMap.enabled = next < 2
    this.shadow.visible = this.visible && next < 2
    this.adjustResolution()
  }

  capture(copy: () => void) {
    const ratio = this.renderer.getPixelRatio()
    if (ratio !== this.fullRatio) this.renderer.setPixelRatio(this.fullRatio)
    try {
      this.render()
      copy()
    } finally {
      if (ratio !== this.fullRatio) {
        this.renderer.setPixelRatio(ratio)
        this.render()
      }
    }
  }

  setProps(visible: boolean) {
    this.visible = visible
    this.adjustResolution()
    this.props.visible = visible
    this.refresh()
  }
  private refresh() {
    this.scene.background = this.texture ?? (this.visible ? this.deskColor : this.empty)
    this.paper.visible = this.visible && !this.texture
    this.shadow.visible = this.visible && this.detail < 2
  }
  private fit(tex: CanvasTexture, mirror = tex.repeat.x < 0) {
    const w = this.w(),
      h = this.h()
    const rect = cover(w, h, tex.image.width, tex.image.height)
    tex.repeat.set(((mirror ? -1 : 1) * w) / rect.w, h / rect.h)
    tex.offset.set(mirror ? 1 + rect.x / rect.w : -rect.x / rect.w, -rect.y / rect.h)
    tex.updateMatrix()
    return rect
  }
  frame(frame: CameraFrame, still?: HTMLCanvasElement) {
    const source = still ?? frame.source
    if (
      !this.texture ||
      this.texture.image.width !== source.width ||
      this.texture.image.height !== source.height
    ) {
      this.texture?.dispose()
      this.texture = new CanvasTexture(source)
      this.texture.colorSpace = SRGBColorSpace
      this.texture.minFilter = LinearFilter
      this.texture.generateMipmaps = false
      this.refresh()
    }
    if (!still || this.texture.image !== source) {
      this.texture.image = source
      this.texture.needsUpdate = true
    }
    const w = this.w(),
      h = this.h()
    const rect = this.fit(this.texture, frame.mirrored)
    // The camera may change orientation while a reference image is frozen.
    const crop = still ? cover(w, h, frame.source.width, frame.source.height) : rect
    return frame.hands.map((hand) => project(hand, crop, w, h, frame.mirrored))
  }
  endCamera() {
    this.texture?.dispose()
    this.texture = undefined
    this.refresh()
  }
  map(p: Point) {
    this.cursor.set((p.x * 2) / this.w() - 1, 1 - (p.y * 2) / this.h())
    this.ray.setFromCamera(this.cursor, this.camera)
    return this.ray
  }
  unproject(p: Point, z: number) {
    const ray = this.map(p).ray
    return ray.at((z - ray.origin.z) / ray.direction.z, new Vector3())
  }
  screen(p: { x: number; y: number; z: number }) {
    const v = new Vector3(p.x, p.y, p.z).project(this.camera)
    return { x: (1 + v.x) * this.w() * 0.5, y: (1 - v.y) * this.h() * 0.5 }
  }
  render() {
    this.renderer.render(this.scene, this.camera)
  }
}
