import type { Point } from '../types'
import type { Rect } from '../render/layout'

export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
export type View = { width: number; height: number; focal: number }
export type Sample = Point & { time: number; palm: number; outward?: Point }
export type Position = Point & { z: number }

// A conventional wide phone lens, expressed in *cropped* CSS pixels. Keep
// the projection and the hand on the same ray after cover/portrait cropping.
export function projection(width: number, height: number, crop: Rect): View {
  return { width, height, focal: Math.max(crop.w, crop.h) / (2 * Math.tan((35 * Math.PI) / 180)) }
}
export function atDepth(p: Point, depth: number, v: View): Position {
  return {
    x: ((p.x - v.width / 2) * depth) / v.focal,
    y: ((v.height / 2 - p.y) * depth) / v.focal,
    z: -depth,
  }
}
export function toSensor(p: Point, crop: Rect, mirrored: boolean) {
  const x = (p.x - crop.x) / crop.w
  return { x: mirrored ? 1 - x : x, y: (p.y - crop.y) / crop.h }
}
export function toScreen(p: Point, crop: Rect, mirrored: boolean) {
  return { x: crop.x + (mirrored ? 1 - p.x : p.x) * crop.w, y: crop.y + p.y * crop.h }
}

// Estimate pinch depth from projected palm size. This is a scale cue,
// not a metric measurement of the person or the scene.
export function grip(p: Sample, v: View, power: number) {
  const unit = Math.min(v.width, v.height)
  const palm = clamp(p.palm || unit * 0.16, 0.075 * unit, 0.38 * unit)
  const depth = clamp((0.09 * v.focal) / palm, 0.18, 1.35)
  const px = clamp(palm * (0.77 + power * 0.48), unit * 0.11, unit * 0.34)
  // The tracked input is the midpoint of thumb and index. Keep part
  // of the model between them so that the thumb wraps the leading edge.
  const dir = p.outward ?? { x: 0, y: -1 }
  const shift = p.palm ? 0.19 : 0.43
  const edge = p.palm ? 0.14 : 0.42
  const hold = {
    x: clamp(p.x + dir.x * px * shift, px * edge, v.width - px * edge),
    y: clamp(p.y + dir.y * px * shift, px * edge, v.height - px * edge),
  }
  return { place: atDepth(hold, depth, v), size: (px * depth) / v.focal }
}

export function solve(samples: Sample[], v: View, power: number, now: number) {
  const end = samples[samples.length - 1]
  const n = Math.min(v.width, v.height)
  const recent = samples.filter((s) => end.time - s.time <= 170)
  const first = recent[0]
  const dt = Math.max(48, end.time - first.time) / 1000
  const decay = clamp(1 - (now - end.time - 50) / 125, 0, 1)
  // A least-squares velocity over recent samples is much less sensitive to
  // a single landmark jumping during the instant the thumb opens.
  const mean = recent.reduce((sum, s) => sum + (s.time - end.time), 0) / recent.length
  let variance = 0,
    sx = 0,
    sy = 0
  for (const s of recent) {
    const t = s.time - end.time - mean
    variance += t * t
    sx += t * (s.x - first.x)
    sy += t * (s.y - first.y)
  }
  const gain =
    variance > 0 ? ((decay * 1000) / (variance * n)) * clamp((end.time - first.time) / 48, 0, 1) : 0
  const vx = sx * gain,
    vy = sy * gain
  const push = first.palm && end.palm ? clamp((first.palm - end.palm) / first.palm / dt, 0, 3) * decay : 0
  const speed = clamp(Math.hypot(vx, vy) * 0.32 + push * 0.21, 0, 1)
  // A slow release aims along the lens. A flick leads the reticle,
  // including sideways motion. Pull it clear of the gripping fingers.
  const aim = {
    x: v.width * 0.5 + (end.x - v.width * 0.5) * 0.32 + Math.tanh(vx * 0.52) * n * 0.24,
    y: v.height * 0.4 + (end.y - v.height * 0.55) * 0.18 + Math.tanh(vy * 0.51) * n * 0.18,
  }
  const separation = Math.hypot(end.x - aim.x, end.y - aim.y) / n
  const blend = clamp((0.3 - separation) / 0.16, 0, 1)
  aim.y += Math.min(0, end.y - n * 0.23 - aim.y) * blend * blend * (3 - 2 * blend)
  aim.x = clamp(aim.x, v.width * 0.07, v.width * 0.93)
  aim.y = clamp(aim.y, v.height * 0.1, v.height * 0.86)
  const restingDepth = 1.45 + power * 0.34
  const depth = restingDepth + speed * 0.97
  // Shorten the flight on wide screens to keep the apex inside the image.
  const clearance = (Math.min(aim.y * 0.54, v.height * 0.17) * restingDepth * 0.53) / v.focal
  const duration = clamp(Math.sqrt((8 * clearance) / 9.81), 0.255, 0.46) * (1 - speed * 0.26)
  return { aim, depth, duration, spin: vx < 0 ? -1 : 1 }
}

// Solve the initial vertical speed so that a projectile under gravity meets
// the tracked image patch exactly at t=duration. Camera Z points backwards.
export function flight(from: Position, target: Position, t: number, duration: number): Position {
  const u = clamp(t / duration, 0, 1)
  return {
    x: from.x + (target.x - from.x) * u,
    y: from.y + (target.y - from.y) * u + 4.905 * duration * duration * u * (1 - u),
    z: from.z + (target.z - from.z) * u,
  }
}
