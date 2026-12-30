import type { RawHand, Point } from '../types'

export interface Rect extends Point {
  w: number
  h: number
}

// Both the shader and the gesture engine use this crop in CSS pixels.
export function cover(w: number, h: number, sourceW: number, sourceH: number): Rect {
  const s = Math.max(w / sourceW, h / sourceH)
  const width = sourceW * s
  const height = sourceH * s
  return { x: (w - width) / 2, y: (h - height) / 2, w: width, h: height }
}

export function project(hand: RawHand, crop: Rect, w: number, h: number, mirror: boolean): RawHand {
  const image = hand.image.slice()
  for (let i = 0; i < image.length; i += 3) {
    image[i] = (crop.x + (mirror ? 1 - image[i] : image[i]) * crop.w) / w
    image[i + 1] = (crop.y + image[i + 1] * crop.h) / h
    image[i + 2] *= crop.w / w
  }
  return { ...hand, image }
}

const tips = [
  [85, 575],
  [257, 125],
  [516, 37],
  [769, 128],
  [995, 344],
]
export class Preview {
  rect: Rect = { x: 0, y: 0, w: 0, h: 0 }
  points = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }))
  center = { x: 0, y: 0 }
  size = 0
  palmSize = 0
  offset = { x: 0, y: 0 }
  goal = { x: 0, y: 0 }

  layout(w: number, h: number, dt: number, soft: boolean) {
    const portrait = h >= w * 1.08
    const mix = soft ? 1 : 1 - Math.exp(-dt * 11)
    this.offset.x += (this.goal.x - this.offset.x) * mix
    this.offset.y += (this.goal.y - this.offset.y) * mix
    const x = (portrait ? 0.5 : 0.656) * w + this.offset.x
    const y = (portrait ? 0.287 : 0.425) * h + this.offset.y
    const height = Math.min(h * (portrait ? 0.58 : 0.861), w * (portrait ? 0.986 : 0.72))
    const width = (height * 1122) / 1402
    const left = x - width * 0.505
    const top = y - height * (portrait ? 0.3 : 0.344)
    Object.assign(this.rect, { x: left, y: top, w: width, h: height })
    tips.forEach(([u, v], i) => {
      const p = this.points[(i + 1) * 4]
      p.x = left + (width * u) / 1122
      p.y = top + (height * v) / 1402
    })
    this.center.x = x
    this.center.y = y
    this.size = Math.min(h * (portrait ? 0.197 : 0.316), w * (portrait ? 0.389 : 0.222))
    this.palmSize = height * 0.271
  }
}
