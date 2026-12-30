import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Vector4,
  type Material,
  type Object3D,
} from 'three'

const halfPi = Math.PI / 2
type Ring = readonly [height: number, width: number, depth?: number]

/**
 * Loft rounded rectangular cross sections along the local Z axis. The table
 * describes the mold in profile, from the back of each part to its front.
 * Shared vertices around each ring keep the highlights seamless at the join.
 */
function shell(rings: Ring[], exponent = 1, steps = 32, upright = false) {
  const xyz: number[] = []
  const index: number[] = []
  const curve = (value: number) => Math.sign(value) * Math.abs(value) ** exponent
  for (const [z, rx, ry = rx] of rings) {
    const start = xyz.length / 3
    for (let j = 0; j < steps; ++j) {
      const angle = (j * 2 * Math.PI) / steps
      xyz.push(rx * curve(Math.cos(angle)), ry * curve(Math.sin(angle)), z)
      if (start) {
        const a = start + j,
          b = start + ((j + 1) % steps)
        index.push(a - steps, b - steps, a, a, b - steps, b)
      }
    }
  }
  const end = xyz.length / 3 - steps
  for (let j = 1; j + 1 < steps; ++j) {
    index.push(0, j + 1, j, end, end + j, end + j + 1)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(xyz, 3))
  geometry.setIndex(index)
  if (upright) geometry.rotateX(-halfPi)
  geometry.computeVertexNormals()
  return geometry
}

function node(parent: Object3D, x = 0, y = 0, z = 0) {
  const joint = new Group()
  joint.position.set(x, y, z)
  parent.add(joint)
  return joint
}

function piece(parent: Object3D, geometry: BufferGeometry, finish: Material, x = 0, y = 0, z = 0) {
  const part = new Mesh(geometry, finish)
  part.position.set(x, y, z)
  part.castShadow = true
  part.receiveShadow = true
  parent.add(part)
  return part
}

function enamel(color: number, roughness: number, metalness = 0.02) {
  return new MeshStandardMaterial({ color, metalness, roughness })
}

// Bake contact shading into the molded parts. This keeps the neck, cuffs
// and shoes readable without a screen-space occlusion pass on phones.
function shade(geometry: BufferGeometry, amount: (x: number, y: number, z: number) => number) {
  const p = geometry.getAttribute('position')
  const rgb: number[] = []
  for (let i = 0; i < p.count; i++) {
    const value = amount(p.getX(i), p.getY(i), p.getZ(i))
    rgb.push(value, value, value)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(rgb, 3))
  return geometry
}

// The eyes live under the smoked visor, so the room still reflects across
// their surface. Blink and expression are continuous even at small sizes.
function visor(face: Vector4) {
  const glass = new MeshPhysicalMaterial({
    color: 0x121a24,
    roughness: 0.235,
    metalness: 0.01,
    envMapIntensity: 0.48,
    specularIntensity: 0.32,
  })
  glass.onBeforeCompile = (shader) => {
    shader.uniforms.uFace = { value: face }
    shader.vertexShader =
      'varying vec2 screenXY;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nscreenXY = position.xy;',
      )
    shader.fragmentShader =
      'varying vec2 screenXY; uniform vec4 uFace;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        vec2 s = screenXY - uFace.xy;
        vec2 p = vec2(abs(s.x) - 0.218, s.y - 0.044);
        float joy = uFace.w;
        float opening = uFace.z * (1.0-smoothstep(0.0,0.74,joy));
        float shut = 1.0 - opening;
        float width = (0.047+0.01*joy)*shut*shut*shut;
        float height = 0.063 * opening*opening;
        float x = clamp(p.x,-width,width);
        p.y -= joy*(0.021 - 11.0*x*x);
        float eye = length(p - vec2(x,clamp(p.y,-height,height)))
                    - mix(0.044,0.014+0.004*joy,shut*shut);
        float lip = clamp(s.x,-0.067,0.067);
        float smile = length(s - vec2(lip,-0.104 - joy*0.02 + (6.1+4.0*joy)*lip*lip)) - 0.013;
        float d = min(eye,smile);
        float aa = max(0.0001, fwidth(d) * 0.65);
        float light = 1.0 - smoothstep(-aa,aa,d);
        float glow = exp2(-max(0.0,d)*63.0);
        totalEmissiveRadiance += vec3(1.92,2.42,2.55)*light + vec3(0.066,0.31,0.52)*glow;
      `,
      )
  }
  glass.customProgramCacheKey = () => 'aetherhand-visor'
  return glass
}

function curve01(t: number) {
  return MathUtils.smoothstep(t, 0, 1)
}

export class Robot {
  readonly root = new Group()
  private readonly pose = node(this.root)
  private readonly torso = node(this.pose)
  private readonly head = node(this.torso, 0, 1.65)
  private readonly aerial = node(this.head, -0.267, 0.464, -0.091)
  private readonly face = new Vector4(0, 0, 1, 0)
  private readonly arms: { shoulder: Group; elbow: Group; side: number }[] = []
  private last = 0
  private celebration = -10
  private lookX = 0
  private lookY = 0

  constructor() {
    this.root.name = 'Pocket assistant'
    const porcelain = enamel(0xf5f2ed, 0.3)
    const molded = porcelain.clone()
    molded.vertexColors = true
    const orange = enamel(0xff6812, 0.285, 0.095)
    const joint = enamel(0x323946, 0.52, 0.08)
    const rubber = enamel(0x191e25, 0.72)
    const steel = enamel(0x8a929b, 0.42, 0.38)
    const pearl = new SphereGeometry(1, 24, 16)

    // Two ceramic helmet halves sit on a graphite gasket.
    const helmetTint = (x: number, y: number, z: number) =>
      (0.87 + 0.13 * curve01((y + 0.53) / 0.32)) *
      (1 - 0.26 * Math.exp(-16 * (y * y + z * z)) * curve01((Math.abs(x) - 0.52) / 0.2))
    piece(
      this.head,
      shade(
        shell(
          [
            [-0.553, 0.13, 0.1],
            [-0.534, 0.32, 0.247],
            [-0.488, 0.48, 0.352],
            [-0.414, 0.594, 0.434],
            [-0.322, 0.668, 0.482],
            [-0.218, 0.713, 0.509],
            [-0.138, 0.73, 0.52],
            [-0.12, 0.728, 0.518],
            [-0.114, 0.713, 0.502],
          ],
          0.78,
          64,
        ),
        helmetTint,
      ),
      molded,
    )
    piece(
      this.head,
      shell(
        [
          [-0.125, 0.716, 0.506],
          [-0.083, 0.716, 0.506],
        ],
        0.78,
        64,
      ),
      joint,
    )
    piece(
      this.head,
      shade(
        shell(
          [
            [-0.103, 0.716, 0.506],
            [-0.097, 0.73, 0.52],
            [-0.078, 0.735, 0.525],
            [0.036, 0.739, 0.529],
            [0.153, 0.73, 0.518],
            [0.234, 0.717, 0.502],
            [0.299, 0.697, 0.479],
            [0.344, 0.677, 0.452],
            [0.371, 0.661, 0.43],
            [0.382, 0.644, 0.41],
            [0.38, 0.631, 0.396],
          ],
          0.76,
          64,
        ),
        helmetTint,
      ),
      molded,
    )
    piece(
      this.head,
      shell(
        [
          [0.353, 0.651, 0.419],
          [0.384, 0.644, 0.409],
          [0.396, 0.638, 0.402],
          [0.403, 0.627, 0.392],
          [0.401, 0.61, 0.38],
        ],
        0.76,
        64,
      ),
      joint,
    )
    piece(
      this.head,
      shell(
        [
          [0.386, 0.624, 0.385],
          [0.408, 0.622, 0.383],
          [0.425, 0.61, 0.377],
          [0.447, 0.568, 0.355],
          [0.472, 0.498, 0.315],
          [0.498, 0.402, 0.257],
          [0.518, 0.288, 0.184],
          [0.531, 0.155, 0.1],
          [0.536, 0.032, 0.021],
        ],
        0.76,
        64,
      ),
      visor(this.face),
    )

    const earBase = shell([
      [-0.11, 0.197],
      [-0.035, 0.214],
      [0.002, 0.211],
      [0.013, 0.19],
    ])
    const earCup = shell([
      [-0.01, 0.168],
      [0, 0.205],
      [0.017, 0.216],
      [0.051, 0.211],
      [0.085, 0.193],
      [0.105, 0.163],
      [0.115, 0.119],
      [0.119, 0.036],
    ])
    const earDot = shell([
      [0.113, 0.084],
      [0.12, 0.079],
      [0.128, 0.064],
      [0.131, 0.012],
    ])
    for (const side of [-1, 1]) {
      const ear = node(this.head, side * 0.732, -0.01, -0.018)
      ear.rotation.y = side * halfPi
      piece(ear, earBase, rubber)
      piece(ear, earCup, orange)
      piece(ear, earDot, porcelain)
    }

    piece(
      this.aerial,
      shell(
        [
          [-0.027, 0.08],
          [0.031, 0.081],
          [0.071, 0.068],
          [0.08, 0.046],
        ],
        1,
        24,
        true,
      ),
      joint,
    )
    piece(
      this.aerial,
      shell(
        [
          [0.055, 0.029],
          [0.316, 0.023],
        ],
        1,
        16,
        true,
      ),
      steel,
    )
    piece(this.aerial, pearl, orange, 0, 0.329).scale.setScalar(0.107)

    piece(
      this.torso,
      shell(
        [
          [0.983, 0.21],
          [1.171, 0.202],
          [1.198, 0.234],
        ],
        1,
        32,
        true,
      ),
      rubber,
    )
    piece(
      this.torso,
      shell(
        [
          [1.032, 0.234],
          [1.046, 0.239],
          [1.082, 0.238],
          [1.088, 0.222],
        ],
        1,
        32,
        true,
      ),
      joint,
    )
    const body = shell(
      [
        [0.485, 0.198, 0.164],
        [0.494, 0.295, 0.246],
        [0.524, 0.357, 0.301],
        [0.574, 0.387, 0.324],
        [0.686, 0.404, 0.337],
        [0.807, 0.402, 0.333],
        [0.944, 0.368, 0.312],
        [1.014, 0.318, 0.27],
        [1.047, 0.252, 0.219],
        [1.053, 0.17, 0.155],
      ],
      0.88,
      40,
      true,
    )
    piece(
      this.torso,
      shade(
        body,
        (x, y, z) =>
          (1 - 0.54 * curve01((y - 0.71) / 0.35)) *
          (1 - 0.28 * curve01((Math.abs(x) - 0.28) / 0.15)) *
          (1 - 0.32 * Math.exp(-52 * (x * x + (y - 0.82) ** 2 + (z - 0.33) ** 2))) *
          (0.73 + 0.27 * curve01((y - 0.49) / 0.165)),
      ),
      molded,
    )
    // Chest badge, seated in a thin milled recess.
    const badge = node(this.torso, 0, 0.821, 0.323)
    badge.rotation.x = -0.135
    piece(
      badge,
      shell([
        [-0.035, 0.112],
        [0.003, 0.11],
        [0.011, 0.099],
        [0.009, 0.081],
      ]),
      steel,
    )
    piece(
      badge,
      shell([
        [0.008, 0.091],
        [0.017, 0.09],
        [0.026, 0.076],
        [0.032, 0.016],
      ]),
      orange,
    )
    piece(
      badge,
      shell(
        [
          [0.027, 0.046, 0.046],
          [0.034, 0.044, 0.044],
        ],
        1.52,
        24,
      ),
      porcelain,
    )

    const shin = shell(
      [
        [0.184, 0.094],
        [0.265, 0.137],
        [0.336, 0.139],
        [0.347, 0.152],
        [0.359, 0.152],
        [0.365, 0.137],
        [0.468, 0.147],
        [0.546, 0.113],
      ],
      1,
      24,
      true,
    )
    const boot = shade(
      shell(
        [
          [0.062, 0.189, 0.235],
          [0.073, 0.201, 0.25],
          [0.113, 0.21, 0.259],
          [0.19, 0.205, 0.25],
          [0.244, 0.186, 0.221],
          [0.288, 0.156, 0.184],
          [0.317, 0.121, 0.123],
          [0.325, 0.06, 0.064],
        ],
        0.83,
        32,
        true,
      ),
      (_x, y, z) =>
        (0.52 + 0.48 * curve01((y - 0.065) / 0.035)) *
        (1 - 0.57 * curve01((y - 0.194) / 0.14) * (1 - curve01((z - 0.13) / 0.106))),
    )
    const sole = shell(
      [
        [0, 0.164, 0.213],
        [0.009, 0.192, 0.233],
        [0.039, 0.201, 0.245],
        [0.068, 0.198, 0.242],
        [0.079, 0.183, 0.215],
      ],
      0.83,
      32,
      true,
    )
    const cuff = shell(
      [
        [-0.264, 0.106],
        [-0.232, 0.112],
        [-0.201, 0.099],
      ],
      1,
      24,
      true,
    )
    const sleeve = shade(
      shell(
        [
          [-0.241, 0.096],
          [-0.222, 0.124],
          [-0.17, 0.142],
          [-0.087, 0.146],
          [-0.025, 0.13],
          [0.013, 0.091],
          [0.032, 0.045],
        ],
        1,
        24,
        true,
      ),
      (_x, y) => 0.59 + 0.41 * Math.sin(Math.PI * curve01((y + 0.252) / 0.286)),
    )
    const glove = shade(
      shell(
        [
          [-0.279, 0.034, 0.044],
          [-0.262, 0.08, 0.086],
          [-0.226, 0.121, 0.13],
          [-0.166, 0.141, 0.149],
          [-0.084, 0.134, 0.146],
          [-0.053, 0.12, 0.131],
          [-0.042, 0.083, 0.104],
        ],
        0.9,
        24,
        true,
      ),
      (_x, y) => 1 - 0.44 * curve01((y + 0.18) / 0.14),
    )
    const wrist = shell(
      [
        [-0.104, 0.139, 0.15],
        [-0.069, 0.135, 0.15],
      ],
      0.9,
      24,
      true,
    )
    for (const side of [-1, 1]) {
      const leg = node(this.pose, side * 0.217, 0, side * 0.028)
      leg.rotation.y = side * 0.13
      piece(leg, shin, joint)
      piece(leg, sole, rubber, 0, 0, 0.042)
      piece(leg, boot, molded, 0, 0, 0.042)
      const shoulder = node(this.torso, side * 0.411, 0.979)
      const elbow = node(shoulder, 0, -0.238)
      this.arms.push({ side, shoulder, elbow })
      piece(shoulder, pearl, joint).scale.setScalar(0.12)
      piece(shoulder, sleeve, molded)
      piece(shoulder, cuff, rubber)
      piece(elbow, pearl, joint).scale.setScalar(0.112)
      piece(elbow, glove, molded)
      piece(elbow, wrist, orange)
      piece(elbow, pearl, porcelain, -0.056 * side, -0.146, 0.123).scale.set(0.074, 0.088, 0.066)
    }
    this.update(0, 0, 0)
  }

  cheer() {
    this.celebration = this.last
  }

  update(t: number, targetX: number, targetY: number) {
    const dt = Math.max(0, t - this.last)
    this.last = t
    const gaze = 1 - Math.exp(-9 * dt)
    this.lookX += (MathUtils.clamp(targetX, -1, 1) - this.lookX) * gaze
    this.lookY += (MathUtils.clamp(targetY, -1, 1) - this.lookY) * gaze
    const age = t - this.celebration
    const cheer = curve01(age / 0.19) * (1 - curve01((age - 0.79) / 0.39))
    const hop = MathUtils.clamp((age - 0.13) / 0.57, 0, 1)
    const breath = Math.sin(t * 2.47)
    const beat = t % 7.2
    const wave = curve01((beat - 0.3) / 0.41) * (1 - curve01((beat - 1.81) / 0.52)) * (1 - cheer)
    const blinkTime = t % 6.71
    const blink = (at: number) => curve01(Math.abs(blinkTime - at) / 0.099)
    const awake = blink(2.42) * blink(4.98) * blink(5.24)
    this.face.set(0.056 * this.lookX, 0.044 * this.lookY, awake, cheer)

    this.pose.position.y = 4 * hop * (1 - hop) * 0.23
    this.pose.rotation.y = 0.175 + this.lookX * 0.074
    this.torso.position.y = 0.015 * breath - 0.061 * cheer * (1 - 4 * hop * (1 - hop))
    this.head.rotation.set(
      -0.21 - 0.19 * this.lookY + 0.022 * breath - 0.09 * cheer,
      0.08 + 0.24 * this.lookX,
      0.064 + 0.035 * Math.sin(1.7 * t) - 0.18 * wave - 0.089 * cheer,
      'YXZ',
    )
    this.aerial.rotation.z = 0.31 + 0.029 * Math.sin(2.9 * t) + 0.13 * cheer * Math.sin(age * 16)
    for (const { side, shoulder, elbow } of this.arms) {
      const hello = side < 0 ? wave : 0
      const lift = hello + cheer
      shoulder.position.x = side * (0.411 + 0.044 * lift)
      shoulder.rotation.set(
        -0.13 + 0.11 * lift,
        -side * (0.09 + 0.05 * lift),
        side *
          (0.34 + 0.065 * Math.sin(t * 2.47 + side) + 1.14 * lift + 0.13 * cheer * Math.sin(10 * t + side)),
        'YZX',
      )
      elbow.rotation.set(
        -0.29 + 0.1 * lift,
        0,
        side * (0.08 + 0.645 * lift + 0.47 * hello * Math.cos(12 * t)),
      )
    }
  }
}
