import type { Vector2 } from 'three'
import type { Point } from '../types'
import { Batch } from './material'

const sparks = `
void main(){
  float d=length(v.xy);
  vec3 rgb=mix(uTint,vec3(1.),.44*exp(-d*4.));
  gl_FragColor=vec4(rgb*(exp(-d*4.)+.75*max(0.,1.-d*3.))*v.z,1.);
}`

type Spark = {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  age: number
  r: number
  drag: number
  gravity: number
}

export class Particles {
  readonly batch: Batch
  private next = 0
  private pool: Spark[] = Array.from({ length: 1100 }, () => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    age: 0,
    r: 0,
    drag: 0,
    gravity: 0,
  }))

  constructor(view: Vector2) {
    this.batch = new Batch(view, 1850, 6, sparks)
  }
  clear() {
    for (const particle of this.pool) particle.life = 0
  }

  burst(p: Point, count: number, radius: number, speed: number, life = 0.8, gravity = 110) {
    for (let i = 0; i < count; i++) {
      const particle = this.pool[this.next]
      this.next = (this.next + 1) % this.pool.length
      const a = Math.random() * Math.PI * 2
      const k = speed * (0.15 + Math.random() ** 2)
      const c = Math.cos(a),
        s = Math.sin(a)
      const d = radius * Math.random()
      particle.x = p.x + c * d
      particle.y = p.y + s * d
      particle.vx = c * k
      particle.vy = s * k
      particle.r = 1 + Math.random() ** 3 * 7
      particle.age = 0
      particle.life = life * (0.4 + Math.random())
      particle.drag = 1.3 + Math.random() * 1.9
      particle.gravity = gravity
    }
  }

  step(
    dt: number,
    time: number,
    w: number,
    h: number,
    tint: number[],
    soft: boolean,
    demo: boolean,
    focus: Point | null,
    radius: number,
  ) {
    for (const p of this.pool) {
      if (p.age >= p.life) continue
      const fade = 1 - p.age / p.life
      const drag = Math.exp(-p.drag * dt)
      p.vx *= drag
      p.vy = p.vy * drag + p.gravity * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.age += dt
      const k = p.r * (0.48 + fade * 0.52)
      const factor = 0.012
      const ox = p.vx * factor,
        oy = p.vy * factor
      const a = (soft ? 1.2 : 2.35) * fade
      this.batch.vertex(p.x - k - ox, p.y - k - oy, -1, -1, a)
      this.batch.vertex(p.x + k, p.y - k, 1, -1, a)
      this.batch.vertex(p.x + k + ox, p.y + k + oy, 1, 1, a)
      this.batch.vertex(p.x - k, p.y + k, -1, 1, a)
    }
    // Small helixes accelerating inwards along the summoning plane.
    if (focus)
      for (let i = 0; i < 170; i++) {
        const age = (time * 0.48 + i * 0.61803) % 1
        const a = i * 5.4 + age * age * 2.6
        const r = radius * (1.28 - 0.98 * age * age)
        const s = 1.3 + (i % 5) * 0.58
        this.batch.sprite(
          focus.x + r * Math.cos(a),
          focus.y + r * Math.sin(a),
          s,
          s,
          Math.sin(age * Math.PI) * 1.2,
        )
      }
    if (demo)
      for (let i = 0; i < (soft ? 42 : 165); i++) {
        const s = 1 + (i % 11) ** 2 * 0.05
        const x = ((i * 0.61803) % 1) * w + Math.sin(i + time * 0.32) * 21
        const y = (1 - ((i * 0.75487 + time * s * 0.004) % 1)) * h
        this.batch.sprite(
          x,
          y,
          s,
          s,
          (0.36 + 0.26 * Math.sin(i * 1.131 + time * 1.72)) * (x < w * 0.35 ? 0.42 : 1),
        )
      }
    this.batch.flush(tint)
  }
}
