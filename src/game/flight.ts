import type { Quaternion } from 'three'
import type { Point } from '../types'
import type { Rect } from '../render/layout'

export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
export type View = { width: number; height: number; focal: number }
/** `palm` is the length of a palm facing the lens, in pixels, at the distance
 * of the hand. `distance` to the fingertips and `turn`, the rotation of the
 * hand, are absent for a mouse. */
export type Sample = Point & {
  time: number
  palm: number
  outward?: Point
  distance?: number
  turn?: Quaternion
}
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
/** Place a point along its viewing ray. Turning the phone keeps this
 * distance, while the depth along the optical axis changes. */
export function atRange(p: Point, range: number, v: View): Position {
  const x = (p.x - v.width / 2) / v.focal,
    y = (v.height / 2 - p.y) / v.focal
  const k = range / Math.hypot(x, y, 1)
  return { x: x * k, y: y * k, z: -k }
}
export function fromScene(p: Position, v: View): Point {
  return { x: v.width / 2 - (p.x * v.focal) / p.z, y: v.height / 2 + (p.y * v.focal) / p.z }
}
export function toSensor(p: Point, crop: Rect, mirrored: boolean) {
  const x = (p.x - crop.x) / crop.w
  return { x: mirrored ? 1 - x : x, y: (p.y - crop.y) / crop.h }
}
export function toScreen(p: Point, crop: Rect, mirrored: boolean) {
  return { x: crop.x + (mirrored ? 1 - p.x : p.x) * crop.w, y: crop.y + p.y * crop.h }
}

/** Length of an average palm, wrist to middle knuckle, in metres. */
export const PALM = 0.09
export function grip(p: Sample, v: View, power: number) {
  const unit = Math.min(v.width, v.height)
  const palm = clamp(p.palm || unit * 0.16, 0.075 * unit, 0.38 * unit)
  const depth = clamp(p.distance ?? (PALM * v.focal) / palm, 0.18, 1.35)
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

export function solve(samples: Sample[], v: View, power: number, now: number, prediction?: Sample) {
  const measured = samples[samples.length - 1]
  const end = prediction ?? measured
  const n = Math.min(v.width, v.height)
  let start = samples.length - 1
  while (start > 0 && measured.time - samples[start - 1].time <= 170) start--
  const first = samples[start]
  const dt = Math.max(48, measured.time - first.time) / 1000
  const decay = clamp(1 - (now - end.time - 50) / 125, 0, 1)
  // A least-squares velocity over recent samples is much less sensitive to
  // a single landmark jumping during the instant the thumb opens.
  let mean = 0
  for (let i = start; i < samples.length; i++) mean += samples[i].time - measured.time
  mean /= samples.length - start
  let variance = 0,
    sx = 0,
    sy = 0
  for (let i = start; i < samples.length; i++) {
    const s = samples[i]
    const t = s.time - measured.time - mean
    variance += t * t
    sx += t * (s.x - first.x)
    sy += t * (s.y - first.y)
  }
  const gain =
    variance > 0 ? ((decay * 1000) / (variance * n)) * clamp((measured.time - first.time) / 48, 0, 1) : 0
  const vx = sx * gain,
    vy = sy * gain
  const push = first.palm && end.palm ? clamp((first.palm - end.palm) / first.palm / dt, 0, 3) * decay : 0
  const speed = clamp(Math.hypot(vx, vy) * 0.32 + push * 0.21, 0, 1)
  // A slow release aims along the lens. A flick leads the reticle,
  // including sideways motion. Pull it clear of the gripping fingers.
  // A mouse or a touch has no hand to aim with and points directly.
  const aim = !end.palm
    ? {
        x: end.x + Math.tanh(vx * 0.52) * n * 0.2,
        // Just clear of the finger that covers the picture.
        y: end.y - Math.min(n * 0.2, 96) + Math.tanh(vy * 0.51) * n * 0.16,
      }
    : {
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

// Solve the initial speed so that a projectile under gravity meets the
// tracked image patch exactly at t=duration. Camera Z points backwards.
// `up` opposes gravity: the phone may be pointed at the floor. Beyond
// `duration` the same parabola continues for a throw that hits nothing.
const level = { x: 0, y: 1, z: 0 }
export function flight(
  from: Position,
  target: Position,
  t: number,
  duration: number,
  up: Position = level,
): Position {
  const u = Math.max(0, t / duration)
  const lift = 4.905 * duration * duration * u * (1 - u)
  return {
    x: from.x + (target.x - from.x) * u + lift * up.x,
    y: from.y + (target.y - from.y) * u + lift * up.y,
    z: from.z + (target.z - from.z) * u + lift * up.z,
  }
}
