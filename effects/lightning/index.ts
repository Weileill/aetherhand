import type { Vector2 } from 'three'
import type { Point } from '../../src/types'
import { Batch } from '../../src/render/material'

// Narrow white ion channel, brilliant colored envelope and broad light spill.
const ion = `
void main(){
  float d=abs(v.x);
  float a=max(.009,fwidth(v.x)*.45);
  float core=1.-smoothstep(.047-a,.047+a,d);
  vec3 color=vec3(.96,1.,1.)*core+uTint*(exp(-11.*d)*1.3+.27*exp(-3.9*d));
  gl_FragColor=vec4(color*v.z,1.);
}`
const flare = `
void main(){
  float r=length(v.xy);
  float bloom=pow(max(0.,1.-r),3.);
  float streak=pow(max(0.,1.-abs(v.x)),3.)*exp(-abs(v.y)*130.);
  vec3 color=uTint*(bloom*.78+2.*streak)+vec3(.95,1.,1.)*(exp(-r*24.)+streak)*1.5;
  gl_FragColor=vec4(color*v.z,1.);
}`

export class Lightning {
  rays: Batch
  lights: Batch
  private seed = 1
  private paths = [new Float32Array(130), new Float32Array(130), new Float32Array(130)]
  constructor(view: Vector2) {
    this.rays = new Batch(view, 8200, 5, ion)
    this.lights = new Batch(view, 64, 4, flare)
  }
  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  // Recursive midpoint displacement with a diminishing roughness spectrum.
  // Forks share an actual vertex with their parent channel.
  private bolt(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    r: number,
    amp: number,
    depth: number,
    taper: boolean,
    bow = 0,
  ) {
    const length = Math.hypot(bx - ax, by - ay)
    if (length < 3 || amp < 0.04) return
    const n = length > 145 ? 64 : length > 60 ? 32 : 16
    const a = this.paths[depth]
    a[0] = ax
    a[1] = ay
    a[2 * n] = bx
    a[2 * n + 1] = by
    let displace = length * 0.235
    for (let step = n; step >= 2; step >>= 1) {
      for (let i = step; i < 2 * n; i += step * 2) {
        const x = (a[i - step] + a[i + step]) * 0.5
        const y = (a[i - step + 1] + a[i + step + 1]) * 0.5
        const dx = a[i + step] - a[i - step]
        const dy = a[i + step + 1] - a[i - step + 1]
        const bend = (displace * (this.random() * 2 - 1)) / Math.max(1, Math.hypot(dx, dy))
        a[i] = x - bend * dy + (this.random() - 0.5) * displace * 0.44
        a[i + 1] = y + bend * dx + (this.random() - 0.5) * displace * 0.44 - (step === n ? bow : 0)
      }
      displace *= 0.545
    }
    for (let j = 0; j < n; j++) {
      const i = j * 2
      const x = a[i],
        y = a[i + 1],
        dx = a[i + 2] - x,
        dy = a[i + 3] - y
      const len = Math.hypot(dx, dy)
      const fade = taper ? 1 - j / n : 1
      const k = (r * (0.3 + 0.7 * fade)) / Math.max(0.2, len)
      const nx = -dy * k,
        ny = dx * k
      const brightness = amp * fade * (0.75 + this.random() * 0.38)
      const ox = dx * k * 0.067,
        oy = dy * k * 0.067
      this.rays.vertex(x + nx - ox, y + ny - oy, 1, 0, brightness)
      this.rays.vertex(x - nx - ox, y - ny - oy, -1, 0, brightness)
      this.rays.vertex(x + dx - nx + ox, y + dy - ny + oy, -1, 0, brightness)
      this.rays.vertex(x + dx + nx + ox, y + dy + ny + oy, 1, 0, brightness)
      if (depth && j > 1 && this.random() < 3.6 / n) {
        const angle = Math.atan2(by - ay, bx - ax) + (this.random() - 0.5) * 3.1
        const size = length * (0.16 + 0.61 * this.random()) * Math.sqrt(fade)
        this.bolt(
          x,
          y,
          x + Math.cos(angle) * size,
          y + Math.sin(angle) * size,
          r * 0.51,
          amp * 0.81,
          depth - 1,
          true,
        )
      }
    }
  }

  draw(points: Point[], span: number, time: number, strength: number, soft: boolean) {
    const width = Math.min(26, Math.max(10, span * 0.105))
    for (let i = 1; i <= 5; i++) {
      const p = points[4 * i]
      const now = time * (soft ? 3.2 : 10) + i * 0.21
      const phase = Math.floor(now)
      const power = strength * (soft ? 0.72 : 0.96 + 0.14 * Math.sin(phase * 71 + i))
      const glow = span * (0.46 + 0.04 * Math.sin(phase + i))
      this.lights.sprite(p.x, p.y, glow, glow, power * 1.4)
      this.lights.sprite(p.x, p.y, glow * 0.35, glow * 0.35, power * 1.5)
      if (i > 1) {
        const prev = points[4 * i - 4]
        const distance = Math.hypot(prev.x - p.x, prev.y - p.y)
        // A short afterimage bridges topology changes between two discharges.
        for (let ghost = 0; ghost <= 1; ghost++) {
          this.seed = (phase - ghost) * 2719 + i * 101
          this.bolt(
            prev.x,
            prev.y,
            p.x,
            p.y,
            width * (ghost ? 0.53 : 1),
            power * (ghost ? 0.47 : 1.2),
            ghost ? 0 : 2,
            false,
            distance * 0.13,
          )
        }
        if (distance < span * 0.6)
          this.bolt(p.x, p.y, prev.x, prev.y, width * 0.45, power * 0.8, 1, false, distance * 0.28)
      }
      this.seed = i * 773 + phase * 231
      const angle = -Math.PI * 0.5 + (i - 3) * 0.733 + (this.random() - 0.5) * 0.84
      const len = span * (0.41 + this.random() * 0.86)
      this.bolt(
        p.x,
        p.y,
        p.x + len * Math.cos(angle),
        p.y + len * Math.sin(angle),
        width * 0.83,
        power,
        2,
        true,
      )
    }
  }

  stroke(path: Point[], strength: number) {
    if (path.length < 2) return
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i]
      const dx = b.x - a.x,
        dy = b.y - a.y,
        len = Math.hypot(dx, dy)
      if (len < 0.05) continue
      const nx = (dy / len) * 16,
        ny = (-dx / len) * 16
      const amp = strength * (0.22 + (0.76 * i) / path.length)
      this.rays.vertex(a.x + nx, a.y + ny, -1, 0, amp)
      this.rays.vertex(a.x - nx, a.y - ny, 1, 0, amp)
      this.rays.vertex(b.x - nx, b.y - ny, 1, 0, amp)
      this.rays.vertex(b.x + nx, b.y + ny, -1, 0, amp)
    }
    const tip = path[path.length - 1]
    this.lights.sprite(tip.x, tip.y, 38, 38, 1.4)
  }
  flush(tint: number[]) {
    this.rays.flush(tint)
    this.lights.flush(tint)
  }
}
