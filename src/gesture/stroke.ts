import { distance } from '../hand'
import type { Point } from '../types'

export interface Circle {
  center: Point
  radius: number
}

function bounds(path: Point[], start: number) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (let i = start; i < path.length; i++) {
    const { x, y } = path[i]
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top }
}

// Allow a lead-in before the circle. Reject loops made by reversing
// direction, narrow ellipses and scribbles crossing through the center.
export function fitCircle(path: Point[], palm: number): Circle | null {
  const end = path.length - 1
  for (let start = 0; start <= end - 12; start += 2) {
    if (distance(path[start], path[end]) > palm * 2) continue
    const box = bounds(path, start)
    const radius = (box.height + box.width) / 4
    if (
      radius < palm * 0.54 ||
      Math.min(box.height, box.width) < radius * 1.47 ||
      distance(path[start], path[end]) > radius * 0.62
    )
      continue

    let winding = 0,
      travel = 0,
      deviation = 0
    let x = path[start].x - box.x,
      y = path[start].y - box.y
    for (let i = start + 1; i <= end; i++) {
      const nx = path[i].x - box.x,
        ny = path[i].y - box.y
      const angle = Math.atan2(x * ny - nx * y, x * nx + y * ny)
      winding += angle
      travel += Math.abs(angle)
      const error = Math.hypot(nx, ny) / radius - 1
      deviation += error * error
      x = nx
      y = ny
    }
    if (
      Math.abs(winding) >= (Math.PI * 330) / 180 &&
      travel < Math.PI * 2.45 &&
      deviation / (end - start) < 0.041
    ) {
      return { center: { x: box.x, y: box.y }, radius }
    }
  }
  return null
}

const COUNT = 64

// Sample by arc length, so pauses and changes of drawing speed do not
// change a rune. Keep its aspect ratio and direction in screen space.
function normalize(path: Point[]) {
  const box = bounds(path, 0)
  const scale = Math.max(1e-6, box.width, box.height)
  const lengths = [0]
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + distance(path[i - 1], path[i]))
  const total = lengths[lengths.length - 1]
  const samples: Point[] = []
  let j = 1
  for (let i = 0; i < COUNT; i++) {
    const at = (i * total) / COUNT
    while (j + 1 < path.length && lengths[j] < at) j++
    const a = path[j - 1],
      b = path[j]
    const t = (at - lengths[j - 1]) / Math.max(1e-6, lengths[j] - lengths[j - 1])
    samples.push({ x: (a.x + (b.x - a.x) * t - box.x) / scale, y: (a.y + (b.y - a.y) * t - box.y) / scale })
  }
  return { samples, scale, length: total / scale }
}

const runes = [
  {
    name: 'triangle',
    closed: true,
    path: [
      [0, -1],
      [1, 0.8],
      [-1, 0.8],
      [0, -1],
    ],
  },
  {
    name: 'star',
    closed: true,
    path: [
      [0, -1],
      [0.59, 0.81],
      [-0.95, -0.31],
      [0.95, -0.31],
      [-0.59, 0.81],
      [0, -1],
    ],
  },
  {
    name: 'bolt',
    closed: false,
    path: [
      [0.4, -1],
      [-0.55, 0],
      [0.55, 0],
      [-0.4, 1],
    ],
  },
].map(({ name, closed, path }) => ({ name, closed, ...normalize(path.map(([x, y]) => ({ x, y }))) }))

export function recognizeRune(path: Point[], radius: number) {
  // The pen never lifts in mid-air. Permit a short move from the previous
  // rune's final vertex to the starting vertex of the next one.
  const step = Math.max(1, Math.floor(path.length / 24))
  for (let skip = 0; skip <= path.length * 0.25; skip += step) {
    const rune = matchRune(skip ? path.slice(skip) : path, radius)
    if (rune) return rune
  }
  return null
}

function matchRune(path: Point[], radius: number) {
  if (path.length < 6) return null
  const input = normalize(path)
  if (input.scale < radius * 0.47) return null
  for (const rune of runes) {
    if (Math.abs(input.length / rune.length - 1) > 0.3) continue
    if (rune.closed && distance(path[0], path[path.length - 1]) > input.scale * 0.36) continue
    // Dot/cross sums give the least-squares rotation without a search
    // over angles. A closed rune may begin on any edge and turn either way.
    for (let offset = 0; offset < (rune.closed ? COUNT : 1); offset += 2) {
      for (const direction of [1, -1]) {
        for (const mirror of [1, -1]) {
          let dot = 0,
            cross = 0,
            squared = 0
          for (let i = 0; i < COUNT; i++) {
            const j = direction === 1 ? i : COUNT - i - 1
            const a = rune.samples[(j + offset) % COUNT],
              b = input.samples[i]
            dot += a.x * mirror * b.x + a.y * b.y
            cross += a.x * mirror * b.y - a.y * b.x
            squared += a.x * a.x + a.y * a.y + b.x * b.x + b.y * b.y
          }
          const error = squared - 2 * Math.hypot(dot, cross)
          if (error / COUNT < 0.012) return rune.name
        }
      }
    }
  }
  return null
}
