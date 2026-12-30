import {
  PlaneGeometry,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Object3D,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  type Texture,
} from 'three'
import { Fluid, SPENT, type Runoff } from './fluid'

const vertex = `
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vLocal;
  varying vec4 vClip;
  varying float vDepth;
  varying vec2 vCrop;
  uniform sampler2D background;
  #ifndef USE_INSTANCING
    attribute float depth;
  #endif
  void main(){
    vec4 p=vec4(position,1.);
    vec3 n=normal;
    #ifdef USE_INSTANCING
      mat3 m=mat3(instanceMatrix);
      vec3 scale2=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
      n=m*(normal/max(scale2,vec3(1e-12)));
      p=instanceMatrix*p;
      vDepth=2.*sqrt(scale2.x);
    #else
      vDepth=depth;
    #endif
    vLocal=p.xyz;
    vNormal=normalize(normalMatrix*n);
    vec4 view=modelViewMatrix*p;
    vView=-view.xyz;
    gl_Position=vClip=projectionMatrix*view;
    // The camera frame is mirrored before upload, but remains uncropped.
    vec2 size=vec2(textureSize(background,0));
    float ratio=projectionMatrix[1][1]*size.y/(projectionMatrix[0][0]*size.x);
    vCrop=min(vec2(1.),vec2(ratio,1./ratio));
  }
`

// Refract the frame under the mesh. Fresnel-weighted reflections borrow the
// colors of the same room. The shader returns display RGB to the alpha pass.
const fragment = `
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vLocal;
  varying vec4 vClip;
  varying vec2 vCrop;
  varying float vDepth;
  uniform sampler2D background;
  uniform float decode;
  uniform float clock;
  uniform float fade;
  uniform float floorFilm;
  uniform float tension;
  vec3 frame(vec2 uv){
    vec3 c=texture2D(background,clamp(uv,0.001,0.999)).rgb;
    return decode>.5 ? pow(c,vec3(1./2.2)) : c;
  }
  void main(){
    float mask=1.;
    if(floorFilm>.5){
      mask=smoothstep(0.000072,0.00039,vDepth);
      if(mask<.01)discard;
    }
    vec3 eye=normalize(vView);
    vec3 n=normalize(vNormal);
    vec3 c=vLocal*91.;
    float r1=sin(c.x*1.31+c.z*0.89+clock*5.4+sin(c.y));
    float r2=sin(c.x*.62-c.y*1.33-c.z*.55-clock*7.7+sin(c.x*.42));
    n=normalize(n+vec3(r1,r2,r1*r2)*tension);
    if(dot(eye,n)<0.)n=-n;
    float mu=clamp(dot(eye,n),0.,1.);
    float rim=pow(1.-mu,3.);
    float amount=clamp(vDepth*37.,0.,1.);
    vec2 uv=.5+.5*vClip.xy/vClip.w*vCrop;
    vec3 ray=refract(-eye,n,1./1.333);
    vec2 offset=(ray+eye).xy*vCrop * clamp((.037+2.1*vDepth)/vClip.w,.018,.218);
    if(floorFilm>.5) offset*=2.35;
    vec3 transmitted=frame(uv+offset);
    vec3 mirror=reflect(-eye,n);
    vec3 reflected=frame(uv*.53+.235+mirror.xy*.36);
    vec3 sky=mix(vec3(.12,.26,.36),vec3(.86,.96,1.),smoothstep(-.49,.62,mirror.y));
    float light=pow(max(dot(mirror,normalize(vec3(-.4,.8,.5))),0.),48.);
    light+=.58*pow(max(dot(mirror,normalize(vec3(.58,.52,-.60))),0.),28.);
    float strip=pow(max(0.,1.-abs(mirror.y-.26)),22.)*smoothstep(-.5,.25,-mirror.x);
    vec3 color=mix(transmitted*vec3(.55,.86,1.),vec3(.12,.60,.79),.08+.16*amount);
    color=mix(color,mix(reflected,sky,.64),.14+.63*rim);
    float glint=pow(max(0.,1.-abs(mirror.x+.58+.06*r2)),41.)*smoothstep(.04,.54,mirror.z);
    color+=vec3(.87,.98,1.)*(1.49*light+.71*strip+.47*rim+.51*glint);
    color+=vec3(.02,.052,.066)*(.55+r1*.22+r2*.23);
    float alpha=mix(.81,.99,rim);
    if(floorFilm>.5){
      float film=smoothstep(.00017,.00073,vDepth);
      float edge=(1.-smoothstep(.00028,.00074,vDepth))*smoothstep(.00017,.0004,vDepth);
      color=mix(frame(uv)*vec3(.68,.78,.82),color,film);
      color+=vec3(.55,.78,.86)*(.28*edge+.27*rim);
      alpha=.31+.55*film+.21*edge;
    }
    gl_FragColor=vec4(color,mask*alpha*fade);
  }
`

function optics(frame: Texture, film = false) {
  const m = new ShaderMaterial({
    transparent: true,
    side: DoubleSide,
    depthWrite: true,
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      background: { value: frame },
      decode: { value: frame.colorSpace === SRGBColorSpace ? 1 : 0 },
      clock: { value: 0 },
      fade: { value: 1 },
      floorFilm: { value: film ? 1 : 0 },
      tension: { value: 0.043 },
    },
  })
  m.forceSinglePass = true
  return m
}

const attribute = (count: number, dimension: number) =>
  new BufferAttribute(new Float32Array(count * dimension), dimension).setUsage(DynamicDrawUsage)

class Film {
  readonly geometry = new BufferGeometry()
  readonly point: BufferAttribute
  readonly depth: BufferAttribute
  readonly index: BufferAttribute
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>
  constructor(count: number, faces: number, material: ShaderMaterial) {
    this.point = attribute(count, 3)
    this.depth = attribute(count, 1)
    this.index = new BufferAttribute(new Uint16Array(faces * 3), 1).setUsage(DynamicDrawUsage)
    this.geometry.setAttribute('position', this.point)
    this.geometry.setAttribute('depth', this.depth)
    this.geometry.setAttribute('normal', attribute(count, 3))
    this.geometry.setIndex(this.index)
    this.mesh = new Mesh(this.geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.visible = false
  }
}

class PalmWater extends Film {
  private readonly u: Float32Array
  private readonly v: Float32Array
  private readonly sample = new Vector3()
  constructor(frame: Texture) {
    const steps = 14,
      sides = 68,
      count = (steps + 1) * sides
    super(count * 2, steps * sides * 4, optics(frame))
    this.u = new Float32Array(count)
    this.v = new Float32Array(count)
    let k = 0
    for (let level = 0; level <= steps; level++)
      for (let j = 0; j < sides; j++) {
        const a = (j * 2 * Math.PI) / sides,
          r = Math.sin((level / steps) * Math.PI * 0.5)
        const i = level * sides + j
        this.u[i] = r * Math.cos(a)
        this.v[i] = r * Math.sin(a)
        if (!level) continue
        const end = level * sides + ((j + 1) % sides)
        this.index.setXYZ(k, i - sides, i, end)
        this.index.setXYZ(k + 3, i - sides, end, end - sides)
        this.index.setXYZ(k + 6, count + i - sides, count + end, count + i)
        this.index.setXYZ(k + 9, count + i - sides, count + end - sides, count + end)
        k += 12
      }
  }

  set(fluid: Fluid, clock: number) {
    const count = this.u.length,
      p = this.sample,
      normal = fluid.palmNormal
    for (let i = 0; i < count; i++) {
      const half = fluid.column(p, this.u[i], this.v[i])
      const y = half * normal.y,
        z = half * normal.z
      this.point.setXYZ(i, p.x, p.y + y, p.z + z)
      this.point.setXYZ(count + i, p.x, p.y - y, p.z - z)
      this.depth.setX(i, 2 * half)
      this.depth.setX(i + count, 2 * half)
    }
    this.point.needsUpdate = this.depth.needsUpdate = true
    this.geometry.computeVertexNormals()
    this.mesh.visible = true
    this.mesh.material.uniforms.clock.value = clock
    this.mesh.material.uniforms.tension.value = 0.085
  }
}

class FilmOnPlane extends Film {
  private readonly orientation = new Matrix4()
  private readonly boundary: Float32Array
  private readonly filtered: Float32Array
  constructor(wet: Runoff, frame: Texture) {
    const { width: w, rows: h, dx } = wet
    super(w * h, (w - 1) * (h - 1) * 2, optics(frame, true))
    this.boundary = new Float32Array(w * h)
    this.filtered = new Float32Array(w * h)
    let k = 0
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        this.point.setXYZ(
          i,
          (x - (w - 1) * 0.5 + 0.23 * Math.sin(y * 1.12 + x * 0.42)) * dx,
          (y - (h - 1) * 0.5 + 0.21 * Math.cos(x * 1.24 - y * 0.43)) * dx,
          0,
        )
        const toe = 13 + 6 * Math.sin(x * 0.84) + 4 * Math.sin(x * 0.51)
        this.boundary[i] = Math.min(1, y / toe, (h - 1 - y) / 6, x / 5, (w - 1 - x) / 5)
        if (y && x) {
          this.index.setXYZ(k, i - w - 1, i - w, i)
          this.index.setXYZ(k + 3, i - w - 1, i, i - 1)
          k += 6
        }
      }
    this.mesh.renderOrder = 1
  }

  set(wet: Runoff, time: number, fade: number) {
    this.mesh.visible = wet.active
    if (!wet.active) return
    this.orientation.makeBasis(wet.right, wet.up, wet.normal)
    this.mesh.quaternion.setFromRotationMatrix(this.orientation)
    this.mesh.position.copy(wet.center)
    const { height: raw, width: w } = wet
    const d = this.filtered
    for (let i = w; i < d.length - w; i++)
      d[i] = (0.56 * raw[i] + 0.11 * (raw[i - 1] + raw[i + 1] + raw[i - w] + raw[i + w])) * this.boundary[i]
    const normals = this.geometry.getAttribute('normal')
    let first = d.length,
      last = 0
    for (let i = w; i < d.length - w; i++) {
      const h = d[i]
      if (h > 0.00007) {
        first = Math.min(first, i)
        last = i
      }
      this.depth.setX(i, h)
      this.point.setZ(i, Math.min(0.014, h))
      const s = 8.6 / wet.dx
      normals.setXYZ(i, (d[i - 1] - d[i + 1]) * s, (d[i - w] - d[i + w]) * s, 1)
    }
    // Skip dry rows when the wet patch occupies a fraction of the grid.
    const stride = (w - 1) * 6
    this.mesh.visible = last > 0
    const start = Math.floor(first / w) - 1
    this.geometry.setDrawRange(start * stride, Math.max(0, Math.floor(last / w) + 1 - start) * stride)
    normals.needsUpdate = this.point.needsUpdate = this.depth.needsUpdate = true
    const u = this.mesh.material.uniforms
    u.clock.value = time
    u.fade.value = fade
    u.tension.value = 0.043 + 0.071 * Math.exp(-3 * time)
  }
}

// Soft contact and refracted light on the palm. Render only while held.
function palmLight() {
  const mesh = new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: { value: 0 } },
      vertexShader: `
     varying vec2 q;
     void main(){
       q=uv*2.-1.;
       gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
     }
   `,
      fragmentShader: `
     varying vec2 q;
     uniform float time;
     void main(){
       float radius=length(q);
       float path=radius+.042*sin(11.*q.x+4.*time)+.029*sin(13.*q.y-time*3.);
       float line=1.-smoothstep(.01,.10,abs(path-.60));
       float caustic=line*(.5+.5*sin(5.*q.x-time*2.))*(1.-smoothstep(-.6,.6,q.y));
       vec3 color=mix(vec3(.12,.17,.23),vec3(.89,1.,1.),caustic);
       gl_FragColor=vec4(color,.27*(1.-smoothstep(.18,1.,radius))+.28*caustic);
     }
   `,
    }),
  )
  mesh.renderOrder = -1
  return mesh
}

const vertical = new Vector3(0, 1, 0)
const friction = (n: number) => Math.max(0, Math.min(1, n))

/** One scoop. All geometry and instances are local to the throw. The shared
 * background belongs to Studio and is never disposed or modified here. */
export class Water {
  readonly root = new Group()
  private readonly space = new Group()
  private readonly light = palmLight()
  private readonly fluid = new Fluid()
  private readonly pool: FilmOnPlane
  private readonly palm: PalmWater
  private readonly sheet: Film
  private readonly beads: InstancedMesh<SphereGeometry, ShaderMaterial>
  private readonly transform = new Object3D()
  private readonly work = new Vector3()
  private readonly cross = new Vector3()
  private readonly area = new Float32Array(this.fluid.nodes.length)
  private readonly normals = this.fluid.nodes.map(() => new Vector3())
  private used = 0
  private duration = 0
  private clock = 0
  constructor(background: Texture) {
    const f = this.fluid
    this.pool = new FilmOnPlane(f.wet, background)
    this.palm = new PalmWater(background)
    this.sheet = new Film(f.nodes.length * 2, f.triangles.length * 2, optics(background))
    this.sheet.mesh.renderOrder = 2
    this.beads = new InstancedMesh(
      new SphereGeometry(1, 8, 6),
      optics(background),
      f.nodes.length + f.links.length,
    )
    this.beads.instanceMatrix.setUsage(DynamicDrawUsage)
    this.beads.count = 0
    this.beads.frustumCulled = false
    this.beads.renderOrder = 3
    this.beads.material.uniforms.tension.value = 0
    this.space.add(this.light, this.palm.mesh, this.pool.mesh, this.sheet.mesh, this.beads)
    this.root.add(this.space)
  }

  hold(p: Vector3, diameter: number, fill: number, dt: number, onPalm = false) {
    this.space.visible = fill > 0.001
    this.clock += dt
    this.fluid.hold(p, diameter, fill, dt)
    this.palm.set(this.fluid, this.clock)
    this.light.visible = onPalm
    if (onPalm) {
      const d = this.fluid.size
      this.light.position.set(p.x, p.y - d * 0.215, p.z)
      this.light.scale.set(d * 1.15, d * 0.46, 1)
      this.light.material.uniforms.time.value = this.clock
    }
    this.used = 0
    // Capillary beads on the moving lip. Each takes off with a fraction
    // of the crest velocity and follows gravity back into the scoop.
    const f = this.fluid
    for (let j = 0; j < 19; j++) {
      const angle = j * 2.4 + Math.sin(this.clock * 3 + j) * 0.077
      const x = Math.cos(angle),
        z = Math.sin(angle)
      const radius = f.size * (0.014 + 0.009 * Math.cos(j * 14.77))
      f.column(this.work, x, z)
      const speed = Math.sqrt(f.size) * (0.47 + 0.91 * f.agitation + 0.38 * Math.sin(j * 4.43))
      const t = (this.clock + j * 0.65) % 0.73
      const height = Math.max(0, t * (speed - 4.905 * t))
      this.work.y += height
      this.work.x += x * height * 0.43
      this.work.z -= z * height * 0.43
      this.stretch(this.work, this.cross.copy(f.palmNormal), radius, radius * 1.22)
    }
    this.beads.count = this.used
    this.beads.instanceMatrix.needsUpdate = true
  }

  release(p: Vector3, target: Vector3, duration: number, normal: Vector3) {
    this.light.visible = false
    this.duration = Math.max(0.1, duration)
    if (this.space.visible) this.fluid.release(p, target, this.duration, normal)
  }

  flight(age: number, target: Vector3) {
    if (!this.space.visible) return
    const f = this.fluid
    f.advance(age)
    // Optical tracking moves the entire local reference frame, rather than
    // applying an unphysical force to every droplet on every camera frame.
    this.space.position.subVectors(target, f.goal).multiplyScalar(friction(age / this.duration))
    this.draw(age)
  }

  private stretch(center: Vector3, axis: Vector3, r: number, halfLength: number) {
    const d = this.transform
    d.position.copy(center)
    if (axis.lengthSq() > 0.000000001) d.quaternion.setFromUnitVectors(vertical, axis.normalize())
    else d.quaternion.identity()
    d.scale.set(r, halfLength, r)
    d.updateMatrix()
    this.beads.setMatrixAt(this.used++, d.matrix)
  }

  private draw(age: number) {
    this.palm.mesh.visible = false
    const f = this.fluid,
      n = f.nodes.length
    const { index, geometry, point, depth, mesh } = this.sheet
    const fade = 1 - friction((age - this.duration - 4.95) / 0.95)
    this.pool.set(f.wet, Math.max(0, age - this.duration), fade)
    if (age > this.duration + 1.4) {
      mesh.visible = this.beads.visible = false
      return
    }
    this.area.fill(0)
    this.used = 0
    let k = 0
    for (let i = 0; i < n; i++) {
      f.nodes[i].faces = 0
      this.normals[i].set(0, 0, 0)
    }
    for (const l of f.links) l.faces = 0
    for (const t of f.triangles) {
      const { a, b, c, links } = t
      const x = f.nodes[a],
        y = f.nodes[b],
        z = f.nodes[c]
      if (
        x.phase === SPENT ||
        x.phase !== y.phase ||
        y.phase !== z.phase ||
        links[0].broken ||
        links[1].broken ||
        links[2].broken
      )
        continue
      const normal = this.cross.subVectors(y, x).cross(this.work.subVectors(z, x))
      const share = normal.length() / 6
      this.area[a] += share
      this.area[b] += share
      this.area[c] += share
      this.normals[a].add(normal)
      this.normals[b].add(normal)
      this.normals[c].add(normal)
      x.faces++
      y.faces++
      z.faces++
      links[0].faces++
      links[1].faces++
      links[2].faces++
      index.setXYZ(k, a, b, c)
      index.setXYZ(k + 3, c + n, b + n, a + n)
      k += 6
    }

    for (let i = 0; i < n; i++) {
      const q = f.nodes[i]
      if (q.phase === SPENT) continue
      if (!q.faces) {
        const radius = Math.cbrt((3 * q.mass) / (4000 * Math.PI))
        this.stretch(
          q,
          this.work.copy(q.speed),
          radius,
          radius * (1 + Math.min(1.5, q.speed.length() * 0.18)),
        )
        continue
      }
      // The sheet becomes thinner as neighboring parcels move apart.
      const fromHand = Math.max(0, 1 - age / 0.083)
      const normal = this.normals[i].normalize().lerp(f.palmNormal, fromHand).normalize()
      const half =
        q.half * fromHand + (1 - fromHand) * Math.min(0.014, q.mass / (2000 * Math.max(1e-7, this.area[i])))
      this.work.copy(q).addScaledVector(normal, half)
      point.setXYZ(i, this.work.x, this.work.y, this.work.z)
      this.work.copy(q).addScaledVector(normal, -half)
      point.setXYZ(i + n, this.work.x, this.work.y, this.work.z)
      depth.setX(i, 2 * half)
      depth.setX(i + n, 2 * half)
    }
    // Surface tension collects the free edges into ligaments. A broken
    // ligament leaves its end particles to be rendered as separate drops.
    for (const l of f.links) {
      if (l.broken || l.faces > 1) continue
      const a = f.nodes[l.a],
        b = f.nodes[l.b]
      if (a.phase !== b.phase || a.phase === SPENT) continue
      const direction = this.work.subVectors(a, b)
      const distance = direction.length()
      const width = Math.min(
        0.0058,
        Math.sqrt(((a.mass + b.mass) * 0.15) / (1000 * Math.PI * Math.max(0.002, distance))),
      )
      this.stretch(this.cross.lerpVectors(a, b, 0.5), direction, width, distance * 0.56 + width * 0.55)
    }
    index.array.fill(0, k)
    index.needsUpdate = point.needsUpdate = depth.needsUpdate = true
    geometry.setDrawRange(0, k)
    geometry.computeVertexNormals()
    mesh.visible = k > 0
    mesh.material.uniforms.clock.value = this.clock + age
    mesh.material.uniforms.fade.value = fade
    mesh.material.uniforms.tension.value = 0.086
    this.beads.count = this.used
    this.beads.visible = this.used > 0
    this.beads.instanceMatrix.needsUpdate = true
    this.beads.material.uniforms.fade.value = fade
  }

  dispose() {
    this.root.removeFromParent()
    for (const part of [this.light, this.palm.mesh, this.pool.mesh, this.sheet.mesh, this.beads]) {
      part.geometry.dispose()
      part.material.dispose()
    }
    this.beads.dispose()
    this.root.clear()
  }
}
