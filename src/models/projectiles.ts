import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three'

export type Kind = 'swirl' | 'ink' | 'ice' | 'custom' | 'water'
type Solid = Exclude<Kind, 'custom' | 'water'>
type Impact = { root: Group; update: (age: number) => void }

const tau = Math.PI * 2
const sat = (x: number) => MathUtils.clamp(x, 0, 1)
const smooth = (x: number) => MathUtils.smoothstep(x, 0, 1)
const ease = (x: number) => 1 - (1 - sat(x)) ** 3

function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function mesh(parent: Object3D, geometry: BufferGeometry, material: Material) {
  const part = new Mesh(geometry, material)
  parent.add(part)
  return part
}

function surface(points: number[], colors: number[], index?: number[]) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  if (colors.length) geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  if (index) geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

// A closed row with no duplicated vertices, for a continuous specular highlight.
function bridge(index: number[], start: number, count: number) {
  for (let i = 0; i < count; i++) {
    const a = start + i,
      b = start + ((i + 1) % count)
    index.push(a, b, b + count, a, b + count, a + count)
  }
}

function chocolate() {
  return new MeshPhysicalMaterial({
    color: 0x7a391c,
    vertexColors: true,
    roughness: 0.44,
    clearcoat: 0.12,
    clearcoatRoughness: 0.36,
  })
}

function pigment(color: string) {
  const paint = new MeshPhysicalMaterial({
    color,
    vertexColors: true,
    metalness: 0.61,
    roughness: 0.14,
    clearcoat: 1,
    clearcoatRoughness: 0.085,
    iridescence: 0.84,
    iridescenceIOR: 1.38,
    iridescenceThicknessMinimum: 130,
    iridescenceThicknessMaximum: 460,
  })
  paint.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 pInk;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        pInk = position;
        #ifdef USE_INSTANCING
          pInk = (instanceMatrix*vec4(position,1.0)).xyz;
        #endif
      `,
      )
    shader.fragmentShader =
      'varying vec3 pInk;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        float angle = clamp(1.0-dot(normal,normalize(vViewPosition)),0.0,1.0);
        float curl = sin(5.3*pInk.y + 1.9*sin(pInk.x*6.2 + pInk.z*4.7));
        float band = sin(8.2*curl + 2.6*sin(pInk.z*10.0+pInk.y*7.4) + 5.0*angle);
        vec3 film = 0.5+0.5*cos(vec3(0.0,2.1,4.2)+10.0*angle+2.8*curl+band);
        diffuseColor.rgb *= 0.88 + 0.24*band;
        diffuseColor.rgb += film*film*(0.08 + 0.53*angle + 0.19*pow(max(0.0,band),4.0));
      `,
      )
  }
  return paint
}

// A single helical relief keeps the spiral solid when it tumbles, with a
// compressed base and a sideways pull as the strand leaves the top.
function coil() {
  const points: number[] = [],
    colors: number[] = [],
    index: number[] = []
  const rows = 108,
    sides = 64
  for (let i = 0; i <= rows; i++) {
    const t = i / rows
    const base = 0.52 * (1 - Math.pow(t, 1.52)) * Math.sqrt(1 - Math.max(0, 1 - t / 0.201) ** 2 * 0.67)
    const pull = -0.067 * smooth((t - 0.51) / 0.32) + 0.205 * smooth((t - 0.81) / 0.238)
    for (let j = 0; j < sides; j++) {
      const a = (tau * j) / sides
      const phase = t * 3.04 + a / tau + 0.018 * Math.sin(a * 2.0 + t * 9.3)
      const ridge = (0.012 + Math.sin(Math.PI * phase) ** 2) ** 0.29
      const grain =
        0.024 * Math.sin(3 * a + t * 19) +
        0.012 * Math.cos(7 * a + t * 34) +
        0.004 * Math.cos(17 * a - t * 67)
      const blend = smooth((t - 0.13) / 0.16) * (1 - smooth((t - 0.76) / 0.15))
      const r = base * (1 + grain - 0.318 * (1 - ridge) * blend)
      const tone = (1 - (1 - ridge) * 0.91 * blend) * (1 + grain * 3.8) * (0.67 + 0.33 * smooth(t / 0.11))
      points.push(pull + r * Math.sin(a), -0.4 + 0.844 * t, r * Math.cos(a))
      colors.push(tone, tone * 0.965, tone * 0.94)
    }
    if (i < rows) bridge(index, i * sides, sides)
  }
  for (let i = 1; i < sides - 1; i++) index.push(0, i + 1, i)
  return surface(points, colors, index)
}

// Surface tension keeps this nearly spherical. Raised folds and streaks of
// pigment catch reflections at different angles as the object rolls.
function liquid() {
  const points: number[] = [],
    colors: number[] = [],
    index: number[] = []
  const rows = 48,
    sides = 72
  for (let i = 0; i <= rows; i++) {
    const lat = (i / rows - 0.5) * Math.PI
    for (let j = 0; j < sides; j++) {
      const angle = (tau * j) / sides
      const x = Math.sin(angle) * Math.cos(lat),
        y = Math.sin(lat),
        z = Math.cos(angle) * Math.cos(lat)
      const ribbon = Math.sin(7 * y - 3 * x + 2.7 * Math.sin(2.7 * x + 3 * z))
      const tide = 0.012 * Math.sin(5 * x + 2 * y) * Math.sin(4 * z - 3 * y)
      const bulge =
        0.057 * Math.exp(19 * (0.79 * x + 0.59 * y + 0.131 * z - 1)) +
        0.038 * Math.exp(28 * (-0.76 * x - 0.45 * y + 0.466 * z - 1))
      const r = 0.47 + tide + 0.007 * ribbon + bulge
      points.push(x * r, y * r, z * r)
      const c = 0.89 + 0.2 * ribbon + 0.14 * Math.sin(x * 9 + z * 4)
      colors.push(c, c, c)
    }
    if (i < rows) bridge(index, i * sides, sides)
  }
  // Azimuth increases from +Z to +X. Connect the rings in outward order.
  return surface(points, colors, index)
}

function chipped(radius: number, detail: number, jitter: number) {
  const g = new IcosahedronGeometry(radius, detail)
  const p = g.getAttribute('position')
  const v = new Vector3()
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const displacement = radius * 0.061
    v.set(
      x + displacement * Math.sin(37 * y + 26 * z),
      y + displacement * Math.sin(23 * z - 36 * x),
      z + displacement * Math.sin(45 * x - 13 * y),
    )
    v.setLength(radius * (1 + jitter * Math.sin(x * 46.2 + y * 31.4 + z * 66.1)))
    p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()
  return g
}

function glacier(root: Group) {
  const inside = chipped(0.455, 5, 0.066),
    rnd = random(29)
  const p = inside.getAttribute('position'),
    col: number[] = []
  const c = new Color(),
    pale = new Color(0xcbfeff)
  for (let i = 0; i < p.count; i += 3) {
    const tone = rnd()
    c.set(0x053688).lerp(pale, tone * tone)
    for (let j = i; j < i + 3; j++) {
      const ice = 0.78 + 0.43 * p.getY(j) + 0.28 * rnd()
      col.push(c.r * ice, c.g * ice, c.b * ice)
    }
  }
  inside.setAttribute('color', new Float32BufferAttribute(col, 3))
  mesh(root, inside, new MeshStandardMaterial({ vertexColors: true, roughness: 0.23, metalness: 0.21 }))
  mesh(
    root,
    chipped(0.478, 3, 0.026),
    new MeshStandardMaterial({
      color: 0x6acdf6,
      roughness: 0.17,
      metalness: 0.18,
      opacity: 0.29,
      transparent: true,
      depthWrite: false,
    }),
  ).renderOrder = 1
  const crust = chipped(0.5, 3, 0.028)
  const barycentric = new Float32Array(crust.getAttribute('position').count * 3)
  for (let i = 0; i < barycentric.length / 3; i++) barycentric[3 * i + (i % 3)] = 1
  crust.setAttribute('facet', new Float32BufferAttribute(barycentric, 3))
  const glass = new MeshPhysicalMaterial({
    color: 0xacddff,
    roughness: 0.11,
    metalness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.135,
    transparent: true,
    opacity: 0.35,
    flatShading: true,
    depthWrite: false,
  })
  glass.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec3 facet; varying vec3 prism;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nprism = facet;')
    shader.fragmentShader =
      'varying vec3 prism;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        float edge=min(min(prism.x,prism.y),prism.z);
        float glint=1.0-smoothstep(0.0,0.018+fwidth(edge)*0.85,edge);
        float fresnel=pow(1.0-max(0.0,dot(normal,normalize(vViewPosition))),2.);
        float frost=0.12+0.88*smoothstep(0.27,0.66,abs(dot(normal,vec3(0.7,-0.6,0.3))));
        totalEmissiveRadiance+=vec3(0.83,1.55,1.98)*(glint*frost+fresnel);
        diffuseColor.a=clamp(diffuseColor.a+0.49*fresnel+0.39*glint*frost,0.0,1.0);
      `,
      )
  }
  mesh(root, crust, glass).renderOrder = 2
}

export function projectile(kind: Solid, color: string): Group {
  const root = new Group()
  if (kind === 'swirl') mesh(root, coil(), chocolate())
  else if (kind === 'ink') mesh(root, liquid(), pigment(color))
  else glacier(root)
  return root
}

// Impact shapes are generated once. Animation is evaluated from age alone,
// so a skipped frame cannot leave a droplet suspended in mid-air.
function puddle(thick: boolean, rnd: () => number) {
  const points: number[] = [],
    colors: number[] = [],
    index: number[] = []
  const lobes = Array.from({ length: thick ? 9 : 12 }, (_, i) => ({
    angle: (tau * (i + 0.67 * rnd())) / (thick ? 9 : 12),
    width: (thick ? 0.125 : 0.056) + rnd() * 0.074,
    reach: (thick ? 0.2 : 0.425) * (0.27 + 0.73 * rnd()),
  }))
  const sides = 192
  const section = [
    [0, 1, 1],
    [0.1, 0.996, 1],
    [0.2, 0.97, 1],
    [0.32, 0.919, 1],
    [0.44, 0.807, 0.99],
    [0.515, 0.711, 0.978],
    [0.61, 0.57, 0.97],
    [0.68, 0.46, 0.95],
    [0.74, 0.35, 0.92],
    [0.79, 0.25, 0.91],
    [0.84, 0.19, 0.87],
    [0.93, 0.14, 0.84],
    [0.971, 0.18, 0.96],
    [0.992, 0.146, 0.96],
    [1, 0.052, 0.54],
    [0.986, 0, 0.28],
  ]
  const profile = Array.from({ length: sides }, (_, i) => {
    const a = (tau * i) / sides
    const ripple = 0.076 * Math.sin(5 * a) + 0.038 * Math.cos(8 * a) + 0.021 * Math.sin(11 * a)
    let extension = 0
    for (const l of lobes) {
      const d = (2 * Math.sin((a - l.angle) * 0.5)) / l.width
      extension += l.reach * Math.exp(-d * d * (0.42 + 0.58 * d * d))
    }
    return { a, extension, ripple }
  })
  for (const [radius, height, tone] of section) {
    if (points.length) bridge(index, points.length / 3 - sides, sides)
    for (const { a, extension, ripple } of profile) {
      const r = radius * 0.55 + radius ** 2.6 * ripple + radius ** 3.4 * extension
      const x = r * Math.sin(a),
        y = r * Math.cos(a)
      const wrinkles = Math.sin(x * 16 + 2.32 * Math.cos(y * 7)) * Math.cos(y * 12.4 - x * 2)
      const relief = (thick ? 0.127 : 0.058) * wrinkles + 0.076 * Math.sin(x * 7 + y * 8)
      const z = (thick ? 0.243 : 0.124) * height * (1 + relief)
      points.push(x, y, z)
      const c = tone * (1 + 0.41 * relief)
      colors.push(c, c, c)
    }
  }
  return surface(points, colors, index)
}

// Tear-shaped rivulets grow under the lower edge of the wet mass.
function rivulet() {
  const points: number[] = [],
    colors: number[] = [],
    index: number[] = []
  const section = [
    [0, 0.84],
    [0.2, 0.74],
    [0.39, 0.53],
    [0.63, 0.32],
    [0.77, 0.37],
    [0.852, 0.64],
    [0.891, 0.83],
    [0.913, 0.938],
    [0.942, 0.98],
    [0.973, 0.82],
    [0.991, 0.54],
    [1, 0],
  ]
  for (const [u, r] of section) {
    if (points.length) bridge(index, points.length / 3 - 12, 12)
    for (let j = 0; j < 12; j++) {
      const a = (tau * j) / 12
      points.push(
        Math.cos(a) * r + 0.42 * Math.sin(u * 4),
        -u,
        0.59 * smooth((u - 0.21) / 0.54) + r * Math.sin(a) * 0.68,
      )
      const shade = 0.56 + 0.44 * Math.max(0, Math.sin(a))
      colors.push(shade, shade, shade)
    }
  }
  return surface(points, colors, index)
}

// Clip each crystal at the perpendicular bisectors between neighboring
// nucleation points, then lift and bevel its face. No physics bodies needed.
function fractured(rnd: () => number) {
  const points: number[] = [],
    colors: number[] = []
  const circle = (r: number, a: number) => new Vector2(r * Math.cos(a), r * Math.sin(a))
  const seeds = Array.from({ length: 47 }, () => circle(0.598 * rnd() ** 0.68, rnd() * tau))
  const edge = Array.from({ length: 48 }, (_, i) => circle(0.585, (tau * i) / 48))
  const pale = new Color(0xe2ffff),
    cold = new Color(0x073e98),
    blue = new Color(0x44bbfb)
  for (const seed of seeds) {
    let polygon = edge
    for (const other of seeds) {
      if (seed === other) continue
      const delta = other.clone().sub(seed)
      const limit = (other.lengthSq() - seed.lengthSq()) * 0.5
      const clipped: Vector2[] = []
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i],
          b = polygon[(i + 1) % polygon.length]
        const da = delta.dot(a) - limit,
          db = delta.dot(b) - limit
        if (da <= 0) clipped.push(a)
        if (da > 0 !== db > 0) clipped.push(a.clone().lerp(b, da / (da - db)))
      }
      polygon = clipped
    }
    const lift = 0.048 + rnd() * 0.062
    const tint = cold.clone().lerp(blue, rnd() ** 2)
    const side = blue.clone().lerp(pale, rnd())
    const corners = polygon.map((v) => {
      const r = 1 + 0.078 * Math.sin(7 * v.angle()) + 0.07 * Math.cos(12 * v.angle())
      const q = v.clone().multiplyScalar(r).lerp(seed, 0.041)
      return new Vector3(q.x, q.y, rnd() * 0.051)
    })
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i],
        b = corners[(i + 1) % corners.length]
      points.push(a.x, a.y, a.z, b.x, b.y, b.z, seed.x, seed.y, lift)
      colors.push(...pale.toArray(), ...side.toArray(), ...tint.toArray())
    }
  }

  // Jagged stress fractures growing out from the center of the impact.
  function crack(start: Vector2, angle: number, width: number, n: number) {
    let p = start
    for (let i = 0; i < n; i++) {
      const dir = angle + 0.88 * (rnd() - 0.5)
      const next = p.clone().add(circle(0.054 + 0.11 * rnd(), dir))
      const normal = circle(width * (1 - i / n), dir + Math.PI / 2)
      const a = p.clone().add(normal),
        b = p.clone().sub(normal)
      const c = next.clone().add(normal),
        d = next.clone().sub(normal)
      points.push(
        a.x,
        a.y,
        0.012,
        b.x,
        b.y,
        0.011,
        c.x,
        c.y,
        0.018,
        c.x,
        c.y,
        0.018,
        b.x,
        b.y,
        0.011,
        d.x,
        d.y,
        0.012,
      )
      for (let k = 0; k < 6; k++) colors.push(...(k === 1 || k > 3 ? cold : pale).toArray())
      if (i === 2 && n > 5) crack(next, angle + (rnd() > 0.5 ? 0.68 : -0.68), width * 0.51, 3)
      p = next
    }
  }
  for (let i = 0; i < 17; i++) {
    const angle = ((i + 0.64 * rnd()) * tau) / 17
    crack(circle(0.457, angle), angle, 0.016 + 0.017 * rnd(), 3 + Math.floor(6 * rnd()))
  }
  return surface(points, colors)
}

function debris(root: Group, ice: boolean, heavy: boolean, material: Material, rnd: () => number) {
  const count = ice ? 51 : heavy ? 36 : 46
  const geometry = ice ? chipped(1, 0, 0.21) : new SphereGeometry(1, 10, 7)
  const tint: number[] = []
  for (let i = 0; i < geometry.getAttribute('position').count; i++) {
    if (ice) {
      const c = rnd()
      tint.push(0.05 + c * c * 0.61, 0.35 + c * 0.54, 1)
    } else {
      const shade = 0.61 + 0.39 * smooth(geometry.getAttribute('position').getZ(i) * 1.8)
      tint.push(shade, shade, shade)
    }
  }
  geometry.setAttribute('color', new Float32BufferAttribute(tint, 3))
  const batch = new InstancedMesh(geometry, material, count)
  batch.frustumCulled = false
  root.add(batch)
  const transform = new Object3D()
  const drops = Array.from({ length: count }, (_, i) => {
    const a = (tau * (i + rnd())) / count
    const dist = 0.6 + rnd() * (heavy ? 0.62 : 0.75)
    return {
      a,
      x: dist * Math.cos(a),
      y: dist * Math.sin(a),
      speed: 0.14 + rnd() * (ice ? 0.65 : 0.37),
      radius: (ice ? 0.118 : heavy ? 0.093 : 0.069) * (0.149 + 0.851 * rnd() ** 2.68),
      damp: 0.06 + rnd() * 0.28,
      spin: 12 * rnd() - 6,
      fly: ice ? rnd() > 0.51 : rnd() > 0.79,
    }
  })
  let settled = false
  return (age: number) => {
    const still = age >= (ice ? 1.3 : 5.13)
    if (still && settled) return
    settled = still
    for (let i = 0; i < count; i++) {
      const d = drops[i]
      const t = sat(age / d.speed)
      const travel = 1 - (1 - t) ** 2
      const arc = 4 * t * (1 - t)
      const after = Math.max(0, age - d.speed)
      const radius = Math.max(0.00001, d.radius * (d.fly ? 1 - smooth(after / 0.45) : 1))
      const slip = d.fly ? 5 * Math.min(after, 0.45) ** 2 : ice ? 0 : d.damp * ease(after / 4.6)
      if (radius <= 0.00001) {
        transform.position.set(0, 0, 0)
        transform.scale.setScalar(0.00001)
        transform.updateMatrix()
        batch.setMatrixAt(i, transform.matrix)
        continue
      }
      transform.position.set(
        d.x * travel,
        d.y * travel + 0.18 * arc - slip,
        (0.2 + 0.24 * d.damp) * arc + radius * (ice ? 0.4 : 0.22),
      )
      transform.rotation.set(ice ? d.spin * t : 0, ice ? d.a * t : 0, d.a + (ice ? d.spin * t : 0))
      if (ice) transform.scale.set(radius * 1.5, radius * 0.69, radius * 0.54)
      else transform.scale.set(radius * (1.14 + 0.94 * arc), radius * 0.91, radius * (0.5 + 0.39 * arc))
      transform.updateMatrix()
      batch.setMatrixAt(i, transform.matrix)
    }
    batch.instanceMatrix.needsUpdate = true
  }
}

// A feathered contact shadow grounds the mass on the tracked surface.
// Vertex alpha keeps the falloff smooth at any camera distance.
function contactShadow(parent: Object3D) {
  const points: number[] = [],
    rgba: number[] = [],
    index: number[] = []
  for (const [r, a] of [
    [0, 0.58],
    [0.42, 0.46],
    [0.56, 0.32],
    [0.65, 0.12],
    [0.78, 0],
  ]) {
    if (points.length) bridge(index, points.length / 3 - 48, 48)
    for (let i = 0; i < 48; i++) {
      const theta = (tau * i) / 48
      const radius = r * (1 + 0.033 * Math.sin(5 * theta) + 0.038 * Math.sin(9 * theta))
      points.push(0.018 + radius * Math.sin(theta), -0.037 + radius * Math.cos(theta), -0.046)
      rgba.push(1, 1, 1, a)
    }
  }
  const g = surface(points, [], index)
  g.setAttribute('color', new Float32BufferAttribute(rgba, 4))
  const m = new MeshBasicMaterial({
    color: 0x120f1a,
    transparent: true,
    vertexColors: true,
    depthWrite: false,
  })
  const shade = mesh(parent, g, m)
  shade.renderOrder = -1
  return m
}

function wave(color: string): Impact {
  const root = new Group()
  const material = new MeshBasicMaterial({ color, transparent: true, depthWrite: false })
  const hoop = mesh(root, new TorusGeometry(0.5, 0.013, 8, 72), material)
  return {
    root,
    update(age) {
      const u = ease(age / 0.39)
      hoop.scale.setScalar(0.58 + u * 1.59)
      material.opacity = 0.78 * (1 - smooth(age / 0.39))
      root.visible = age < 0.39
    },
  }
}

export function contactBurst(kind: Kind, color: string, normalY = 0): Impact {
  const downhill = Math.sqrt(Math.max(0, 1 - normalY ** 2))
  if (kind === 'custom') return wave(color)
  const ice = kind === 'ice',
    thick = kind === 'swirl'
  const root = new Group()
  const rnd = random(Math.floor(Math.random() * 0x7fffffff))
  const coat = ice
    ? new MeshStandardMaterial({
        vertexColors: true,
        transparent: true,
        roughness: 0.16,
        metalness: 0.2,
        side: DoubleSide,
      })
    : thick
      ? chocolate()
      : pigment(color)
  coat.transparent = true
  const splash = mesh(root, ice ? fractured(rnd) : puddle(thick, rnd), coat)
  const shadow = contactShadow(splash)
  const pieces = ice
    ? new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.12,
        metalness: 0.22,
        transparent: true,
      })
    : coat
  const spray = debris(root, ice, thick, pieces, rnd)
  const drips = Array.from({ length: ice ? 0 : thick ? 4 : 6 }, (_, i) => ({
    x: ((i + 0.11 + 0.74 * rnd()) / (thick ? 4 : 6)) * 0.9 - 0.45,
    radius: (thick ? 0.062 : 0.043) * (0.7 + 0.73 * rnd()),
    wait: 0.08 + rnd() * 0.64,
    length: 0.36 + rnd() * (thick ? 0.46 : 0.74),
    duration: 1.5 + rnd() * 3.1,
  }))
  const streams = ice ? null : new InstancedMesh(rivulet(), coat, drips.length)
  if (streams) {
    streams.frustumCulled = false
    root.add(streams)
  }
  const transform = new Object3D()
  function update(age: number) {
    const fade = 1 - smooth(age - 5)
    root.visible = age < 6
    if (!root.visible) return
    pieces.opacity = fade
    coat.opacity = fade * (ice ? 0.79 : 1)
    shadow.opacity = fade * (ice ? 0.81 : 1)
    const spread = ease(age / (thick ? 0.204 : 0.158))
    const radius = 0.47 + 0.53 * spread + 0.08 * Math.sin(Math.PI * spread)
    splash.scale.set(radius, radius, ice ? 1 : 1 + (1 - spread) * 2.1)
    spray(age)
    if (!streams) return
    for (let i = 0; i < drips.length; i++) {
      const d = drips[i],
        flow = ease((age - d.wait) / d.duration)
      const width = Math.max(0.00001, d.radius * smooth(flow * 8) * downhill)
      transform.position.set(d.x, -0.228 + 0.27 * d.x * d.x, 0.001)
      transform.scale.set(width, 0.112 + flow * d.length * downhill, width)
      transform.updateMatrix()
      streams.setMatrixAt(i, transform.matrix)
    }
    streams.instanceMatrix.needsUpdate = true
  }
  update(0)
  return { root, update }
}
