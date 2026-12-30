import type { Mark } from '../game/throws'

/** Expected flight of the held object. Like the reticle it belongs to the
 * interface, and stays out of screenshots and recordings. */
export class FlightPath {
  private readonly ctx: CanvasRenderingContext2D
  private drawn = false
  private ratio = 1
  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!
    this.resize()
  }
  resize() {
    this.ratio = Math.min(devicePixelRatio, 2)
    this.canvas.width = Math.round(innerWidth * this.ratio)
    this.canvas.height = Math.round(innerHeight * this.ratio)
    this.drawn = false
  }
  draw(mark: Mark | undefined, now: number) {
    const { ctx, canvas } = this
    if (!mark && !this.drawn) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    this.drawn = !!mark
    if (!mark) return
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
    const { path, surface, start } = mark
    const open = surface === 'open'
    // Beads run towards the target, evenly spaced on screen. They shrink
    // with distance like the object itself will.
    ctx.lineWidth = 1
    ctx.strokeStyle = '#0b1622'
    ctx.fillStyle = open ? '#ffffff' : '#ffd48f'
    const spacing = 15
    let next = spacing * ((now / 420) % 1)
    next += Math.ceil((start - next) / spacing) * spacing
    let length = 0
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i]
      const step = Math.hypot(b.x - a.x, b.y - a.y)
      for (; next < length + step; next += spacing) {
        const k = (next - length) / step
        const u = (i + k) / path.length
        const radius = Math.max(1.3, Math.min(4.5, (a.size + (b.size - a.size) * k) * 0.0052))
        ctx.beginPath()
        ctx.arc(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, radius, 0, Math.PI * 2)
        const ends = Math.min(1, (next - start) / 30) * (open ? 1.1 - u : 1)
        ctx.globalAlpha = Math.max(0, 0.95 * ends)
        ctx.fill()
        ctx.globalAlpha *= 0.55
        ctx.stroke()
      }
      length += step
    }
    ctx.globalAlpha = 1
  }
}
