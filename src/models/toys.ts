import {
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Material,
  Mesh,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

function finish(color: string, roughness = 0.37, metalness = 0.02) {
  return new MeshStandardMaterial({ color, roughness, metalness })
}
function piece(parent: Group, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

export const bucketHeight = 1.74
export const rimRadius = 1.29
export const ballRadius = 0.636
export const dieSide = 1.06
export const starSize = 1.42

export function basket() {
  const g = new Group()
  const body = finish('#289b90', 0.31)
  const white = finish('#fff8e7', 0.32)
  const underside = finish('#28766c')
  const edge = finish('#52bbaa')
  const profile = [
    [0, 0.06],
    [0.96, 0.06],
    [1, 0.065],
    [1.04, 0.1],
    [1.06, 0.16],
    [1.255, 1.59],
    [1.245, 1.67],
    [1.19, 1.67],
    [1.16, 1.57],
    [0.98, 0.29],
    [0.92, 0.21],
    [0, 0.21],
  ]
  piece(
    g,
    new LatheGeometry(
      profile.map(([x, y]) => new Vector2(x, y)),
      96,
    ),
    body,
  )
  function ring(r: number, tube: number, h: number, material: Material) {
    piece(g, new TorusGeometry(r, tube, 20, 96), material, 0, h).rotation.x = Math.PI * 0.5
  }
  ring(1.02, 0.044, 0.065, underside)
  ring(1.063, 0.025, 0.25, edge)
  ring(1.23, 0.035, 1.53, underside)
  ring(1.236, 0.088, bucketHeight - 0.05, white)
  ring(1.2, 0.032, 1.59, edge)
  // The darker inner wall and contact band give an open vessel real depth.
  const inside = finish('#288379', 0.56)
  piece(
    g,
    new LatheGeometry(
      [
        [1.16, 1.59],
        [0.972, 0.27],
        [0.94, 0.204],
        [0, 0.204],
      ].map(([x, y]) => new Vector2(x, y)),
      80,
    ),
    inside,
  )
  const badge = piece(g, starGeometry(0.47, 0.028, 0.012), white, 0, 0.94, 1.182)
  badge.rotation.x = 0.132
  const handle = finish('#ffbb39', 0.39)
  const path = []
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI
    path.push(new Vector3(1.296 * Math.cos(a), 1.288 - Math.sin(a) * 0.69, -Math.sin(a) * 1.35))
  }
  piece(g, new TubeGeometry(new CatmullRomCurve3(path), 56, 0.048, 10, false), handle)
  for (const sign of [-1, 1]) {
    const pin = piece(g, new CylinderGeometry(0.16, 0.16, 0.134, 40), white, 1.25 * sign, 1.285, 0)
    pin.rotation.z = Math.PI * 0.5
    const cap = piece(g, new SphereGeometry(0.118, 32, 16), handle, 1.311 * sign, 1.285, 0)
    cap.scale.x = 0.42
  }
  g.rotation.y = -0.22
  return g
}

export function starGeometry(size: number, depth: number, round: number) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const angle = ((i * 2) / 10 + 0.5) * Math.PI
    return new Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar((i % 2 ? 0.313 : 0.57) * size - round)
  })
  const shape = new Shape()
  const start = pts[0].clone().lerp(pts[9], 0.21)
  shape.moveTo(start.x, start.y)
  pts.forEach((p, i) => {
    const before = p.clone().lerp(pts[(i + 9) % 10], 0.21)
    const after = p.clone().lerp(pts[(i + 1) % 10], 0.21)
    shape.lineTo(before.x, before.y)
    shape.quadraticCurveTo(p.x, p.y, after.x, after.y)
  })
  shape.closePath()
  const geo = new ExtrudeGeometry(shape, {
    depth,
    bevelThickness: round,
    bevelSize: round,
    bevelSegments: 6,
    curveSegments: 8,
  })
  geo.center()
  return geo
}
export const star = () => piece(new Group(), starGeometry(starSize, 0.27, 0.09), finish('#ffbd27', 0.33))
export function die() {
  const g = new Group()
  const base = finish('#578ee0', 0.31)
  const pips = finish('#fffef4', 0.33)
  piece(g, new RoundedBoxGeometry(dieSide, dieSide, dieSide, 6, 0.174), base)
  const dot = new CircleGeometry(0.091, 32)
  const pattern = [
    [[0, 0]],
    [
      [-1, 1],
      [1, -1],
    ],
    [
      [-1, -1],
      [0, 0],
      [1, 1],
    ],
    [
      [-1, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
    ],
    [
      [-1, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [0, 0],
    ],
    [
      [-1, -1],
      [-1, 0],
      [-1, 1],
      [1, -1],
      [1, 0],
      [1, 1],
    ],
  ]
  // Opposing faces of the die always sum to seven.
  const faces = [
    [0, 0, 5],
    [0, Math.PI, 2],
    [-Math.PI / 2, 0, 3],
    [Math.PI / 2, 0, 4],
    [0, Math.PI / 2, 1],
    [0, -Math.PI / 2, 6],
  ]
  for (const [x, y, n] of faces) {
    const face = new Group()
    face.rotation.set(x, y, 0)
    for (const [i, j] of pattern[n - 1]) {
      const pip = piece(face, dot, pips, i * 0.247, j * 0.247, dieSide / 2 + 0.002)
      pip.castShadow = false
    }
    g.add(face)
  }
  return g
}

export function ball() {
  const g = new Group()
  const base = finish('#f36629', 0.49)
  const grooves = finish('#532b21', 0.63)
  const r = ballRadius
  piece(g, new SphereGeometry(r, 80, 52), base)
  for (const rot of [0, Math.PI * 0.5]) {
    const seam = piece(g, new TorusGeometry(r - 0.009, 0.018, 8, 96), grooves)
    seam.rotation.set(Math.PI / 2, rot, 0, 'YXZ')
    if (rot) seam.rotation.set(0, rot, 0)
    seam.castShadow = false
  }
  for (const sign of [-1, 1]) {
    const p = []
    for (let i = 0; i < 80; i++) {
      const a = (i / 80) * Math.PI * 2
      const x = sign * (0.28 + 0.47 * Math.sin(a) ** 2)
      const scale = Math.sqrt(1 - x * x)
      p.push(new Vector3(x, scale * Math.sin(a), scale * Math.cos(a)).multiplyScalar(r - 0.008))
    }
    const seam = piece(g, new TubeGeometry(new CatmullRomCurve3(p, true), 128, 0.017, 8, true), grooves)
    seam.castShadow = false
  }
  return g
}

export function toy(geometry: BufferGeometry, color: string) {
  return new Mesh(geometry, new MeshStandardMaterial({ color: new Color(color), roughness: 0.32 }))
}
