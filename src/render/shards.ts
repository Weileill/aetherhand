import type { Vector2 } from 'three'
import type { Point } from '../types'
import { Batch } from './material'

const glass = `
void main(){
  float d = min(min(v.x,v.y),1.-v.x-v.y);
  float line = 1.-smoothstep(.008,.06,d);
  vec3 col = mix(uTint,vec3(.94,1.,1.),.58*line+v.x*.37);
  gl_FragColor=vec4(col*(.17+line*.58+.24*v.y)*v.z,1.);
}`

interface Splinter {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  roll: number
  spin: number
  age: number
  life: number
}

// Three vertices per glass facet. Independent tumble and drag break the
// silhouettes as they fall. The fourth degenerate vertex shares the batch.
export class Shards {
  readonly batch: Batch
  private pool: Splinter[] = Array.from({ length: 260 }, () => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    radius: 0,
    roll: 0,
    spin: 0,
    age: 0,
    life: 0,
  }))
  private index = 0
  constructor(view: Vector2) {
    this.batch = new Batch(view, 260, 7, glass)
  }
  clear() {
    for (const s of this.pool) s.life = 0
  }
  scatter(p: Point, n: number, size: number, velocity: number) {
    for (let i = 0; i < n; i++) {
      const s = this.pool[this.index]
      this.index = (this.index + 1) % this.pool.length
      const a = Math.random() * 6.283
      const v = (0.24 + Math.random()) * velocity
      s.x = p.x
      s.y = p.y
      s.vx = Math.cos(a) * v
      s.vy = Math.sin(a) * v - 40
      s.radius = size * (0.17 + Math.random() ** 2)
      s.roll = a
      s.spin = (Math.random() - 0.5) * 10
      s.age = 0
      s.life = 0.52 + 0.69 * Math.random()
    }
  }
  draw(dt: number, tint: number[], soft: boolean) {
    for (const s of this.pool) {
      if (s.age >= s.life) continue
      s.age += dt
      const drag = Math.exp(-2.1 * dt)
      s.vx *= drag
      s.vy = s.vy * drag + 248 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      const a = s.roll + s.age * s.spin
      const z = Math.cos(s.roll * 2 + s.spin * s.age * 1.7)
      const fade = Math.max(0, 1 - s.age / s.life)
      const k = s.radius * fade ** 0.46
      const x = k * Math.cos(a),
        y = k * Math.sin(a)
      const b = (soft ? 0.56 : 1) * (1.1 + 0.88 * Math.abs(z)) * fade
      const ox = y * z * 0.45,
        oy = -x * z * 0.45
      const batch = this.batch
      batch.vertex(s.x + x, s.y + y, 1, 0, b)
      batch.vertex(s.x - x + ox, s.y - y + oy, 0, 1, b)
      batch.vertex(s.x - 0.38 * x - ox, s.y - 0.38 * y - oy, 0, 0, b)
      batch.vertex(s.x + x, s.y + y, 1, 0, b)
    }
    this.batch.flush(tint)
  }
}
