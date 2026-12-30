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
