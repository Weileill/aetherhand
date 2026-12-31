import { Vector3 } from 'three'

const G = 9.81,
  DENSITY = 1000,
  TENSION = 0.072
const clamp = (n: number, limit: number) => Math.max(-limit, Math.min(limit, n))
export const STEP = 1 / 120
export const WIDTH = 17,
  LENGTH = 13
export const CLEAR = 0,
  SPRAY = 1,
  SPENT = 2

const columns = 75,
  rows = 115
// All splashes share the same dry substrate. Only the water state varies.
const contact = Float32Array.from({ length: columns * rows }, (_, i) => {
  const n = Math.sin(i * 16.937) * 19317.47
  return n - Math.floor(n)
})
const channels = Float32Array.from({ length: columns * rows }, (_, i) => {
  const x = i % columns,
    y = Math.floor(i / columns)
  const s = x + 1.27 * Math.sin(y * 0.19 + x * 0.22) + 0.42 * Math.cos(x * 0.37 - y * 0.29)
  return 0.225 * Math.sin(s * 0.98 - y * 0.047) + 0.142 * Math.cos(s * 0.57 + y * 0.081)
})

/** A finite-volume layer on the actual impact plane. Advect depth and
 * momentum together, retaining a thin, pinned film behind the moving front. */
export class Runoff {
  readonly width = columns
  readonly rows = rows
  readonly dx = 0.018
  readonly right = new Vector3(1, 0, 0)
  readonly up = new Vector3(0, 1, 0)
  readonly normal = new Vector3(0, 0, 1)
  readonly center = new Vector3()
  // One step can only carry a parcel into an adjacent cell.
  firstRow = this.rows - 1
  lastRow = 0
  private left = this.width - 1
  private rightEdge = 0
  private readonly size = this.width * this.rows
  private readonly contact = contact
  private readonly channel = channels
  height = new Float32Array(this.size)
  private mx = new Float32Array(this.size)
  private my = new Float32Array(this.size)
  private depth = new Float32Array(this.size)
  private px = new Float32Array(this.size)
  private py = new Float32Array(this.size)
  private readonly offset = new Vector3()
  active = false
  init(target: Vector3, normal: Vector3) {
    this.normal.copy(normal).normalize()
    if (this.normal.lengthSq() < 0.5) this.normal.set(0, 0, 1)
    this.right.crossVectors(new Vector3(0, 1, 0), this.normal)
    if (this.right.lengthSq() < 0.0025) this.right.set(1, 0, 0)
    this.right.addScaledVector(this.normal, -this.right.dot(this.normal)).normalize()
    this.up.crossVectors(this.normal, this.right)
    this.center.copy(target).addScaledVector(this.up, -0.3 * this.up.y)
    this.height.fill(0)
    this.mx.fill(0)
    this.my.fill(0)
    this.firstRow = this.rows - 1
    this.lastRow = this.rightEdge = 0
    this.left = this.width - 1
    this.active = false
  }

  deposit(point: Vector3, volume: number, velocity: Vector3) {
    const d = this.offset.subVectors(point, this.center)
    const x = d.dot(this.right) / this.dx + (this.width - 1) * 0.5
    const y = d.dot(this.up) / this.dx + (this.rows - 1) * 0.5
    if (x < 1 || y < 1 || x >= this.width - 2 || y >= this.rows - 2) return
    this.active = true
    const u = velocity.dot(this.right),
      v = velocity.dot(this.up)
    const col = Math.floor(x),
      row = Math.floor(y)
    this.firstRow = Math.min(this.firstRow, row)
    this.lastRow = Math.max(this.lastRow, row + 1)
    this.left = Math.min(this.left, col)
    this.rightEdge = Math.max(this.rightEdge, col + 1)
    const base = row * this.width + col
    const fx = x % 1,
      fy = y % 1,
      h = volume / (this.dx * this.dx)
    this.add(base, h * (1 - fx) * (1 - fy), u, v)
    this.add(base + 1, h * fx * (1 - fy), u, v)
    this.add(base + this.width, h * (1 - fx) * fy, u, v)
    this.add(base + this.width + 1, h * fx * fy, u, v)
  }
  private add(i: number, h: number, u: number, v: number) {
    this.height[i] += h
    this.mx[i] += h * u
    this.my[i] += h * v
  }
  private send(i: number, h: number, u: number, v: number) {
    this.depth[i] += h
    this.px[i] += h * u
    this.py[i] += h * v
  }

  step(dt: number) {
    if (!this.active) return
    const w = this.width,
      depth = this.height
    const g = G * Math.max(0, this.normal.y)
    const downhill = -G * this.up.y
    const maxSpeed = (0.92 * this.dx) / dt
    this.depth.fill(0)
    this.px.fill(0)
    this.py.fill(0)
    const pressure = (g * dt) / (2 * this.dx)
    const top = this.firstRow,
      bottom = this.lastRow,
      left = this.left,
      right = this.rightEdge
    for (let row = top; row <= bottom; row++)
      for (let col = left; col <= right; col++) {
        const i = row * w + col,
          h = depth[i]
        if (h <= 0) continue
        // Contact-angle hysteresis: not all of the water runs off a wet wall.
        const retained = Math.min(h, 0.000048 + 0.000265 * this.contact[i])
        this.depth[i] += retained
        const mobile = h - retained
        if (mobile < 1e-10) continue
        // The normal acceleration sets hydrostatic pressure. A thin film feels
        // more shear at the surface than a fast, deep rivulet (Poiseuille drag).
        const drag = 1 + dt * (4.3 + (0.000008 + this.contact[i] * 0.000029) / (h * h))
        const channel = (this.channel[i] + 0.17 * (this.contact[i] - 0.5)) * downhill * dt
        const vx = clamp(
          (this.mx[i] / h + channel - pressure * (depth[i + 1] - depth[i - 1])) / drag,
          maxSpeed,
        )
        const vy = clamp(
          (this.my[i] / h + downhill * dt - pressure * (depth[i + w] - depth[i - w])) / drag,
          maxSpeed,
        )
        const x = (Math.abs(vx) * dt) / this.dx,
          y = (Math.abs(vy) * dt) / this.dx
        const sx = vx > 0 ? 1 : -1,
          sy = vy > 0 ? w : -w
        if (row === top && vy < 0 && row > 1) this.firstRow = row - 1
        if (row === bottom && vy > 0 && row < this.rows - 2) this.lastRow = row + 1
        if (col === left && vx < 0 && col > 1) this.left = col - 1
        if (col === right && vx > 0 && col < w - 2) this.rightEdge = col + 1
        this.send(i, mobile * (1 - x) * (1 - y), vx, vy)
        this.send(i + sx, mobile * x * (1 - y), vx, vy)
        this.send(i + sy, mobile * y * (1 - x), vx, vy)
        this.send(i + sx + sy, mobile * x * y, vx, vy)
      }
    this.height = this.depth
    this.depth = depth
    const mx = this.mx,
      my = this.my
    this.mx = this.px
    this.my = this.py
    this.px = mx
    this.py = my
  }
}

class Parcel extends Vector3 {
  readonly speed = new Vector3()
  readonly impulse = new Vector3()
  readonly disk: number
  mass = 0
  half = 0
  phase = CLEAR
  faces = 0
  constructor(
    readonly u: number,
    readonly v: number,
    readonly parent = -1,
  ) {
    super()
    this.disk = Math.min(1, u * u + v * v)
  }
}

interface Link {
  a: number
  b: number
  rest: number
  limit: number
  broken: boolean
  faces: number
}
interface Triangle {
  a: number
  b: number
  c: number
  links: Link[]
}

class Mode {
  x = 0
  speed = 0
  step(acceleration: number, waveNumber: number, dt: number) {
    // First free-surface mode of a finite-depth basin: w² = g k tanh(kh).
    const k = G * waveNumber * Math.tanh(Math.PI * 0.28)
    this.speed += dt * (-k * (this.x + clamp(acceleration, 6.8) / G) - 0.43 * Math.sqrt(k) * this.speed)
    this.x = clamp(this.x + dt * this.speed, 0.58)
  }
}

/** A Lagrangian sheet of water, in metres and seconds. Initial neighbors
 * exchange equal and opposite impulses. Edges thin, pinch off and form drops.
 * Independent of rendering and camera tracking. */
export class Fluid {
  readonly nodes: Parcel[] = []
  readonly links: Link[] = []
  readonly triangles: Triangle[] = []
  readonly wet = new Runoff()
  readonly goal = new Vector3()
  readonly origin = new Vector3()
  readonly palmNormal = new Vector3(0, 1, 0)
  agitation = 0
  private readonly tiltX = new Mode()
  private readonly tiltZ = new Mode()
  private readonly heave = new Mode()
  private readonly velocity = new Vector3()
  private readonly oldVelocity = new Vector3()
  private readonly work = new Vector3()
  private readonly radial = new Vector3()
  private ready = false
  private clock = 0
  private duration = 0
  private solid = true
  size = 0.16
  time = 0

  constructor() {
    const pairs = new Map<number, Link>()
    const link = (a: number, b: number) => {
      const key = Math.min(a, b) * WIDTH * LENGTH + Math.max(a, b)
      let edge = pairs.get(key)
      if (!edge) {
        edge = { a, b, rest: 0, limit: 0, broken: false, faces: 0 }
        this.links.push(edge)
        pairs.set(key, edge)
      }
      return edge
    }
    const tri = (a: number, b: number, c: number) => {
      this.triangles.push({ a, b, c, links: [link(a, b), link(b, c), link(c, a)] })
    }
    for (let row = 0; row < LENGTH; row++)
      for (let col = 0; col < WIDTH; col++) {
        const u = (col * 2) / (WIDTH - 1) - 1,
          v = (row * 2) / (LENGTH - 1) - 1
        this.nodes.push(new Parcel(u * Math.sqrt(1 - 0.5 * v * v), v * Math.sqrt(1 - 0.5 * u * u)))
        const i = row * WIDTH + col
        if (row && col) {
          tri(i - WIDTH - 1, i - WIDTH, i)
          tri(i - WIDTH - 1, i, i - 1)
        }
      }
    // Reserve the beads shed by the free edge when the hand opens.
    for (let i = 0; i < WIDTH * LENGTH; i++) {
      const q = this.nodes[i]
      if (q.disk > 0.78) this.nodes.push(new Parcel(q.u, q.v, i))
    }
  }

  /** `level`: Y is known to be vertical. Otherwise guess the camera's pitch. */
  hold(p: Vector3, diameter: number, fill: number, dt: number, level = false) {
    const d = (this.size = Math.max(0.012, diameter * Math.cbrt(Math.max(0, Math.min(1, fill)))))
    dt = Math.max(1 / 240, Math.min(dt, 0.055))
    this.clock += dt
    this.oldVelocity.copy(this.velocity)
    const accel = this.work.set(0, 0, 0)
    if (this.ready) {
      this.velocity.lerp(accel.subVectors(p, this.origin).multiplyScalar(1 / dt), 1 - Math.exp(-dt * 19))
      accel.subVectors(this.velocity, this.oldVelocity).multiplyScalar(1 / dt)
    }
    this.ready = true
    this.origin.copy(p)
    const steps = Math.ceil(dt / STEP)
    for (let i = 0; i < steps; i++) {
      const k = Math.PI / Math.max(0.07, d)
      this.tiltX.step(accel.x, k, dt / steps)
      this.tiltZ.step(accel.z, k, dt / steps)
      this.heave.step(accel.y, k * 1.8, dt / steps)
    }
    this.agitation = Math.min(1, Math.hypot(this.tiltX.x, this.tiltZ.x, this.heave.x) * 1.72)
    // Lacking a calibrated camera pitch, assume the lens is above the
    // cupped palm. Keep the free surface in view as the wrist rises.
    const elevation = Math.atan2(p.y, -p.z)
    const pitch = level
      ? Math.max(0, Math.min(0.52, 0.16 + elevation))
      : Math.max(0.065, Math.min(0.52, 0.343 + 0.77 * elevation))
    this.palmNormal.set(0, Math.cos(pitch), Math.sin(pitch))
    for (const q of this.nodes) {
      if (q.parent >= 0) {
        q.phase = SPENT
        continue
      }
      q.half = this.column(q, q.u, q.v)
      q.phase = CLEAR
    }
  }

  // The render surface samples this same height field more densely near
  // the meniscus than the Lagrangian mesh needs for numerical integration.
  column(out: Vector3, u: number, v: number) {
    const d = this.size,
      p = this.origin,
      t = this.clock,
      n = this.palmNormal
    const disk = Math.min(1, u * u + v * v),
      rim = disk ** 4
    const crest = Math.cos(u * 8 + t * 5.2) * Math.sin(v * 6 - u * 3 - t * 4.2)
    const splash = Math.sin(16 * v + 5 * u - 4 * t) * Math.cos(7 * v - 13 * u + 4 * t)
    const bulge =
      1 +
      rim *
        (crest * (0.046 + 0.055 * this.agitation) + 0.061 * splash + 0.04 * Math.sin(5 * v - 6 * u + t * 4))
    const x = u * 0.5 * bulge,
      z = -v * 0.439 * bulge
    const wave = this.tiltX.x * x + this.tiltZ.x * z + this.heave.x * 0.15 * (0.5 - disk)
    const ripple = (0.012 + 0.018 * this.agitation) * Math.cos(9 * u + t * 5) * Math.sin(7 * v - t * 7)
    const lip = (0.026 + crest * (0.048 + 0.042 * this.agitation) + 0.028 * splash) * rim
    const level = 0.063 + lip + wave * (0.38 + 0.32 * disk) + ripple + 0.006 * splash
    const thickness = 0.272 * Math.pow(1 - disk, 0.62) * Math.max(0.42, 1 + 1.27 * wave + 0.08 * crest)
    const y = level - 0.5 * thickness
    out.set(p.x + d * x, p.y + d * (y * n.y - z * n.z), p.z + d * (y * n.z + z * n.y))
    return d * thickness * 0.5
  }

  /** Without a `solid` surface at the target the drops fall past it. */
  release(p: Vector3, target: Vector3, duration: number, normal: Vector3, solid = true) {
    this.solid = solid
    if (!this.ready) this.hold(p, 0.16, 1, STEP)
    this.duration = Math.max(0.1, duration)
    this.goal.copy(target)
    this.wet.init(target, normal)
    this.time = 0
    const center = new Vector3(),
      mean = new Vector3()
    const speed = p.distanceTo(target) / this.duration
    const lateral = Math.min(0.83, 0.21 + speed * 0.093)
    const volume = this.size ** 3 * ((Math.PI * 0.5 * 0.439 * 0.272) / 1.62)
    let mass = 0
    for (const q of this.nodes) {
      if (q.parent >= 0) continue
      const depth = (2 * q.half) / this.size
      q.mass = Math.max(0.032, depth)
      mass += q.mass
      center.addScaledVector(q, q.mass)
      // A finite release time stretches the back of the scoop into a tail.
      // The sloshing mode at release is retained as vertical velocity.
      const rough = Math.sin(7 * q.u + 4 * q.v + this.clock) * Math.cos(5 * q.v - 4 * q.u)
      const crest = Math.cos(3 * q.u - 8 * q.v + this.clock)
      // Back edge clings to the fingers longer than the front. Small
      // velocity variations grow into fine ligaments as it leaves the hand.
      const lag = Math.max(0, -q.v) ** 2 * (0.223 + 0.194 * Math.sin(q.u * 11 + this.clock))
      const rim = q.disk ** 5
      const ripple = Math.sin(17.5 * q.u + 19.2 * q.v + this.clock)
      q.speed.set(
        lateral * q.u * (1 + 0.36 * q.v) + 0.11 * rough + 0.208 * rim * ripple,
        this.size * (this.tiltX.speed * q.u - this.tiltZ.speed * q.v) * 0.24 +
          0.072 * Math.cos(5 * q.u + q.v) +
          0.126 * rough +
          0.244 * q.v -
          1.83 * lag +
          0.118 * crest +
          0.21 * rim * ripple,
        -Math.min(1.24, 0.17 * speed) * q.v + 0.089 * rough + speed * lag + 0.21 * rim * crest,
      )
      mean.addScaledVector(q.speed, q.mass)
    }
    center.multiplyScalar(1 / mass)
    mean.multiplyScalar(1 / mass)
    const delta = this.work.subVectors(p, center)
    const launch = target.clone().sub(p).divideScalar(this.duration).sub(mean)
    launch.y += 0.5 * G * this.duration
    this.origin.copy(p)
    for (const q of this.nodes) {
      if (q.parent < 0) {
        q.add(delta)
        q.speed.add(launch)
        q.mass *= (DENSITY * volume) / mass
      } else {
        const parent = this.nodes[q.parent]
        const phase = q.parent * 13.817 + this.clock
        const kick = 0.47 + 0.28 * Math.sin(phase * 67.9)
        this.radial.set(
          q.u * kick,
          0.62 * Math.cos(phase) + q.v * 0.28,
          0.32 * speed * Math.sin(phase * 4.32),
        )
        q.copy(parent)
        q.phase = CLEAR
        q.mass = parent.mass * (0.08 + 0.09 * kick)
        parent.mass -= q.mass
        q.speed.copy(parent.speed).add(this.radial)
        parent.speed.addScaledVector(this.radial, -q.mass / parent.mass)
      }
    }
    for (const edge of this.links) {
      const a = this.nodes[edge.a],
        b = this.nodes[edge.b]
      edge.rest = Math.max(0.002, a.distanceTo(b))
      // A thinning sheet tears first near the rim, where there is less mass.
      edge.limit = edge.rest * (8.1 - 5.0 * a.disk + 1.28 * Math.sin(9 * a.u + 5 * a.v))
      edge.broken = false
    }
  }

  advance(age: number) {
    const until = Math.min(age, 6)
    while (this.time + STEP * 0.5 < until) {
      this.time += STEP
      if (this.time < this.duration + 1.35) this.integrate()
      if (this.wet.active) this.wet.step(STEP)
    }
  }

  private integrate() {
    const delta = this.work
    for (const edge of this.links) {
      if (edge.broken) continue
      const a = this.nodes[edge.a],
        b = this.nodes[edge.b]
      const distance = delta.subVectors(b, a).length()
      if (a.phase !== b.phase || a.phase === SPENT || distance > edge.limit) {
        edge.broken = true
        continue
      }
      if (distance < 1e-6) continue
      // Two free surfaces pull along the edge. Pressure resists compression,
      // while neighbor viscosity dissipates relative, not bulk, velocity.
      const rest = edge.rest
      const reduced = (a.mass * b.mass) / (a.mass + b.mass)
      const pull = 2 * TENSION * rest * Math.max(-1.7, 1 - rest / distance)
      const pressure = Math.min(0, distance - 0.83 * rest) * reduced * 1350
      // Bound the relative displacement from a single link in a substep.
      // This matters for very small scoops, whose mass shrinks cubically.
      const force = clamp(pull + pressure, (0.25 * rest * reduced) / (STEP * STEP))
      delta
        .multiplyScalar((STEP * force) / distance)
        .addScaledVector(b.speed, STEP * reduced * 2.1)
        .addScaledVector(a.speed, -STEP * reduced * 2.1)
      a.impulse.add(delta)
      b.impulse.sub(delta)
    }
    for (const q of this.nodes) {
      if (q.phase === SPENT) continue
      q.speed.addScaledVector(q.impulse, 1 / q.mass)
      q.impulse.set(0, 0, 0)
      q.addScaledVector(q.speed, STEP)
      q.y -= 0.5 * G * STEP * STEP
      q.speed.y -= G * STEP
      const dist = delta.subVectors(q, this.goal).dot(this.wet.normal)
      if (q.phase === SPRAY) {
        if (dist < 0) this.impact(q, dist)
        // Gravity defines this frame. Local +Z may be in front of the lens.
        else if (q.y < this.goal.y - 1.3 || this.time > this.duration + 1.21) q.phase = SPENT
      } else if (this.solid && dist <= 0 && this.time > this.duration * 0.45) this.impact(q, dist)
      else if (this.time > this.duration + 1.21) q.phase = SPENT
    }
  }

  private impact(q: Parcel, dist: number) {
    const n = this.wet.normal
    q.addScaledVector(n, -dist)
    const speed = Math.max(0, -q.speed.dot(n))
    const radial = this.radial.subVectors(q, this.goal)
    const rough = 0.5 + 0.5 * Math.sin(q.u * 64.31 + q.v * 49.05)
    if (radial.lengthSq() < 0.00001) radial.copy(this.wet.up)
    radial.normalize()
    q.speed
      .addScaledVector(n, -n.dot(q.speed))
      .multiplyScalar(0.25)
      .addScaledVector(radial, speed * (0.18 + 0.33 * rough))
    // Normal kinetic energy is partly lost to wetting, partly redirected
    // into a rapidly expanding sheet and secondary ballistic droplets.
    const splash = q.phase === CLEAR && speed > 1.15 ? 0.09 + 0.26 * rough : 0
    this.wet.deposit(q, ((1 - splash) * q.mass) / DENSITY, q.speed)
    if (splash > 0) {
      q.phase = SPRAY
      q.mass *= splash
      q.speed.addScaledVector(n, Math.min(1.68, speed * (0.085 + 0.23 * rough)))
      q.addScaledVector(n, 0.003)
    } else q.phase = SPENT
  }
}
