import type { Point, Tool } from '../types'
import { colors } from './shell'
interface Line {
  path: Point[]
  color: string
  width: number
}
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)

export class Board {
  readonly ctx: CanvasRenderingContext2D
  color = colors[0]
  width = 7
  mode: Tool = 'throw'
  private strokes: Line[] = []
  private current?: Line
  private ends?: [Point, Point]
  private oldEnds?: [Point, Point]
  private atEnd: 0 | 1 = 1
  private ratio = 0
  private cssWidth = 0
  private cssHeight = 0

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!
    this.resize()
  }
  get px() {
    return this.ends ? distance(...this.ends) : 0
  }
  get calibrated() {
    return this.ratio > 0
  }
  get canUndo() {
    return this.strokes.length > 0
  }
  get label() {
    return this.calibrated ? (this.px * this.ratio).toFixed(1) + ' cm' : Math.round(this.px) + ' px'
  }
  calibrate(cm: number) {
    this.ratio = this.px > 0 ? cm / this.px : 0
    this.paint()
  }
  resize() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    if (this.cssWidth && (w !== this.cssWidth || h !== this.cssHeight)) {
      const sx = w / this.cssWidth,
        sy = h / this.cssHeight
      for (const line of this.strokes)
        for (const p of line.path) {
          p.x *= sx
          p.y *= sy
        }
      this.clearMeasurement()
    }
    this.cssWidth = w
    this.cssHeight = h
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(3400000 / (w * h)))
    this.canvas.width = w * ratio
    this.canvas.height = h * ratio
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.paint()
  }
  clearMeasurement() {
    this.ratio = 0
    this.ends = undefined
    this.oldEnds = undefined
    this.paint()
  }
  undo() {
    this.strokes.pop()
    this.paint()
  }
  clear() {
    this.current = undefined
    if (this.mode === 'ruler') this.clearMeasurement()
    else if (this.mode === 'draw') this.strokes = []
    this.paint()
  }
  begin(p: Point) {
    if (this.mode === 'ruler') {
      this.oldEnds = this.ends
      const near = this.ends?.findIndex((x) => distance(x, p) < 24) ?? -1
      if (this.ends && near !== -1) {
        this.atEnd = near === 0 ? 0 : 1
        this.ends = [...this.ends]
      } else {
        this.atEnd = 1
        this.ends = [{ ...p }, { ...p }]
      }
    } else
      this.current = { path: [{ ...p }], width: this.mode === 'make' ? 6 : this.width, color: this.color }
    this.paint()
  }
  drag(p: Point) {
    if (this.mode === 'ruler' && this.ends) this.ends[this.atEnd] = { ...p }
    if (this.current) {
      const path = this.current.path
      if (distance(path[path.length - 1], p) < 1.4 || path.length >= 2500) return
      path.push({ ...p })
    }
    this.paint()
  }
  end(p: Point) {
    this.drag(p)
    const result = this.current?.path
    if (this.mode === 'draw' && this.current) {
      if (this.strokes.length >= 180) this.strokes.shift()
      this.strokes.push(this.current)
    }
    if (this.mode === 'ruler' && this.px < 3) this.ends = this.oldEnds
    this.oldEnds = undefined
    this.current = undefined
    this.paint()
    return result
  }
  cancel() {
    if (this.mode === 'ruler') this.ends = this.oldEnds
    this.oldEnds = undefined
    this.current = undefined
    this.paint()
  }
  private line({ path, color, width }: Line) {
    const c = this.ctx
    c.beginPath()
    c.lineWidth = width
    c.lineCap = c.lineJoin = 'round'
    c.strokeStyle = color
    c.moveTo(path[0].x, path[0].y)
    for (let i = 1; i < path.length; i++) {
      const p = path[i],
        last = path[i - 1]
      c.quadraticCurveTo(last.x, last.y, (p.x + last.x) * 0.5, (p.y + last.y) * 0.5)
    }
    const last = path[path.length - 1]
    c.lineTo(last.x + 0.01, last.y)
    c.stroke()
  }
  private ruler(a: Point, b: Point) {
    const c = this.ctx,
      len = this.px
    if (len < 1) return
    c.save()
    c.translate(a.x, a.y)
    c.rotate(Math.atan2(b.y - a.y, b.x - a.x))
    c.lineWidth = 5
    c.strokeStyle = '#ffffffea'
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(len, 0)
    c.stroke()
    c.lineWidth = 2.5
    c.strokeStyle = '#292922'
    c.stroke()
    c.beginPath()
    const step = this.ratio > 0 ? 1 / this.ratio : 10
    const interval = step * Math.max(1, Math.ceil(9 / step))
    for (let i = 1; i * interval < len; i++) {
      c.moveTo(i * interval, 0)
      c.lineTo(i * interval, i % 5 === 0 ? -11 : -6)
    }
    c.lineWidth = 1.6
    c.stroke()
    for (const x of [0, len]) {
      c.fillStyle = '#ed692f'
      c.beginPath()
      c.arc(x, 0, 7, 0, Math.PI * 2)
      c.fill()
      c.lineWidth = 2
      c.strokeStyle = '#fff'
      c.stroke()
    }
    c.restore()
    const midX = Math.min(this.cssWidth - 60, Math.max(60, (a.x + b.x) / 2))
    const midY = Math.max(34, (a.y + b.y) / 2 - 36)
    c.font = '600 16px Figtree, sans-serif'
    const width = c.measureText(this.label).width + 32
    c.fillStyle = '#292a29'
    c.beginPath()
    c.roundRect(midX - width / 2, midY - 17, width, 34, 17)
    c.fill()
    c.fillStyle = 'white'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(this.label, midX, midY)
  }
  paint() {
    const c = this.ctx
    c.clearRect(0, 0, this.cssWidth, this.cssHeight)
    if (this.mode === 'draw') for (const line of this.strokes) this.line(line)
    if (this.current) {
      this.line(this.current)
      if (this.mode === 'make') {
        const p = this.current.path[0]
        c.beginPath()
        c.arc(p.x, p.y, 9, 0, Math.PI * 2)
        c.strokeStyle = this.color
        c.lineWidth = 2
        c.stroke()
      }
    }
    if (this.mode === 'ruler' && this.ends) this.ruler(...this.ends)
    this.canvas.setAttribute(
      'aria-label',
      this.mode === 'ruler' && this.ends ? '距離 ' + this.label : '手指操作區',
    )
  }
}
