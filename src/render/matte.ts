import { CanvasTexture, DataTexture, LinearFilter } from 'three'
import type { CameraFrame, RawHand } from '../types'
import { cover } from './layout'

// A narrow seed along each bone and a wider search band. Distance to
// the bone is in units of local finger width, independent of resolution.
function capsule(
  prior: Float32Array,
  w: number,
  h: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  ra: number,
  rb: number,
) {
  const r = Math.max(ra, rb) * 2
  const left = Math.max(0, Math.floor(Math.min(ax, bx) - r)),
    right = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r))
  const top = Math.max(0, Math.floor(Math.min(ay, by) - r)),
    bottom = Math.min(h - 1, Math.ceil(Math.max(ay, by) + r))
  const dx = bx - ax,
    dy = by - ay,
    inv = 1 / Math.max(0.01, dx * dx + dy * dy)
  for (let y = top; y <= bottom; y++) {
    for (let x = left, i = y * w + left; x <= right; x++, i++) {
      const u = x - ax,
        v = y - ay
      const t = Math.max(0, Math.min(1, (u * dx + v * dy) * inv))
      const radius = ra + t * (rb - ra)
      const distance = ((u - dx * t) ** 2 + (v - dy * t) ** 2) / (radius * radius)
      if (distance < prior[i]) prior[i] = distance
    }
  }
}

// Learn the colour of this hand under the current lighting. Probe the
// palm interior rather than guessing skin tone or sampling the whole image.
function observeColor(rgba: Uint8ClampedArray, w: number, h: number, hand: RawHand) {
  const p = hand.image
  const first: number[] = [],
    second: number[] = []
  for (const j of [1, 5, 9, 13, 17]) {
    for (const t of [0.1, 0.35, 0.63, 0.88]) {
      const x = Math.floor((p[0] * (1 - t) + p[3 * j] * t) * w)
      const y = Math.floor((p[1] * (1 - t) + p[3 * j + 1] * t) * h)
      if (x < 0 || x >= w || y < 0 || y >= h) continue
      const i = 4 * (y * w + x)
      first.push(rgba[i] - rgba[i + 1])
      second.push(rgba[i + 1] - rgba[i + 2])
    }
  }
  function fit(values: number[]) {
    values.sort((a, b) => a - b)
    if (!values.length) return [0, 50]
    const mid = values[values.length >> 1]
    const range = values[Math.floor(values.length * 0.8)] - values[Math.floor(values.length * 0.2)]
    return [mid, Math.max(9, Math.abs(mid) * 0.48, range * 1.12)]
  }
  const [r, sr] = fit(first),
    [b, sb] = fit(second)
  return (i: number) => {
    const a = (rgba[i] - rgba[i + 1] - r) / sr,
      c = (rgba[i + 1] - rgba[i + 2] - b) / sb
    const dr = r / sr,
      db = b / sb
    const strength = dr * dr + db * db
    // Penalize desaturated background pixels when the observed palm
    // has a distinct hue. Saturated fingertips can be redder than it.
    const fade = strength > 2.8 ? Math.max(0, -(a * dr + c * db) / strength - 0.39) : 0
    const red = rgba[i] - rgba[i + 1],
      blue = rgba[i + 1] - rgba[i + 2]
    const dot = red * r + blue * b,
      mag2 = (r * r + b * b) * (red * red + blue * blue)
    const clash = dot > 0 ? Math.max(0, 0.56 - (dot * dot) / (mag2 + 1)) : 0.56
    const mismatch = clash * Math.min(1, mag2 / 180000)
    return Math.min(3.5, a * a * 0.25) + c * c * 0.67 + fade * fade * 305 + mismatch * 60
  }
}

function seed(prior: Float32Array, w: number, h: number, hand: RawHand, chroma: (i: number) => number) {
  const p = hand.image,
    x = (j: number) => p[j * 3] * w - 0.5,
    y = (j: number) => p[j * 3 + 1] * h - 0.5
  prior.fill(4)
  const size = Math.max(Math.hypot(x(9) - x(0), y(9) - y(0)), Math.hypot(x(5) - x(17), y(5) - y(17)))
  if (size < 4) return
  const bone = (a: number, b: number, r: number, s = r) =>
    capsule(prior, w, h, x(a), y(a), x(b), y(b), size * r, size * s)
  // Extend past the wrist so an arm never ends in a hard horizontal cut.
  const axis = Math.atan2(y(0) - y(9), x(0) - x(9))
  let dir = axis,
    best = -Infinity
  for (let k = -8; k <= 8; k++) {
    const a = axis + 0.14 * k,
      u = Math.cos(a),
      v = Math.sin(a)
    let score = -0.043 * k * k
    for (let d = 0.4; d < 2.7; d += 0.16)
      for (const side of [-0.32, 0, 0.32]) {
        const col = Math.round(x(0) + size * (d * u - v * side)),
          row = Math.round(y(0) + size * (d * v + u * side))
        if (col < 0 || col >= w || row < 0 || row >= h) continue
        score += Math.max(-1, 1 - 0.4 * chroma(4 * (row * w + col)))
      }
    if (score > best) {
      dir = a
      best = score
    }
  }
  capsule(
    prior,
    w,
    h,
    x(0),
    y(0),
    x(0) + 4 * size * Math.cos(dir),
    y(0) + 4 * size * Math.sin(dir),
    size * 0.403,
    size * 0.68,
  )
  bone(0, 1, 0.39, 0.28)
  for (const j of [5, 9, 13, 17]) bone(0, j, 0.39, 0.24)
  bone(1, 5, 0.28, 0.21)
  bone(1, 2, 0.27, 0.18)
  bone(2, 3, 0.18, 0.145)
  bone(3, 4, 0.145, 0.115)
  for (const j of [5, 9, 13, 17]) {
    const r = j === 17 ? 0.108 : 0.132
    bone(j, j + 1, 1.25 * r, r)
    bone(j + 1, j + 2, r, r * 0.92)
    bone(j + 2, j + 3, 0.92 * r, 0.79 * r)
  }
}

// Two competing geodesic distance transforms. An RGB edge raises the
// cost of crossing to the next pixel, making the mask follow the actual
// contours instead of simply revealing a hand-shaped window in the wall.
function separate(
  data: Uint8ClampedArray,
  dist: Float32Array,
  fg: Float32Array,
  bg: Float32Array,
  w: number,
  h: number,
  chroma: (i: number) => number,
  hist: Float32Array,
) {
  const n = w * h
  const bin = (i: number) => {
    const a = Math.max(1, Math.min(62, Math.round((data[i] - data[i + 1]) / 5) + 32))
    const b = Math.max(1, Math.min(62, Math.round((data[i + 1] - data[i + 2]) / 5) + 32))
    return a + b * 64
  }
  hist.fill(0)
  const inside = hist.subarray(0, 4096),
    outside = hist.subarray(4096, 8192)
  const surround = hist.subarray(8192)
  let n1 = 1,
    n2 = 1
  for (let i = 0; i < n; i++) {
    if (dist[i] > 0.43 && dist[i] < 2.8) continue
    const j = bin(4 * i),
      pos = dist[i] <= 0.43
    const array = pos ? inside : outside
    if (pos) n1++
    else {
      n2++
      surround[j + (data[4 * i + 1] >> 5) * 4096]++
    }
    array[j] += 4
    array[j - 1] += 2
    array[j + 1] += 2
    array[j - 64] += 2
    array[j + 64] += 2
    array[j - 63]++
    array[j - 65]++
    array[j + 63]++
    array[j + 65]++
  }
  for (let i = 0; i < n; i++) {
    if (dist[i] >= 4) {
      fg[i] = 155
      bg[i] = 0
      continue
    }
    const d = Math.sqrt(dist[i]),
      j = bin(4 * i)
    const a = inside[j] / n1,
      b = outside[j] / n2
    const c = chroma(4 * i)
    const surroundings = surround[j + (data[4 * i + 1] >> 5) * 4096] / n2
    const contrast = (b - a) / (a + b + 0.012)
    const common = Math.min(1, surroundings * 5500)
    const bias =
      Math.max(contrast * 0.39, contrast * (0.36 + common * 1.16)) +
      Math.min(1.75, Math.max(0, (c - 9) * 0.22))
    fg[i] = Math.max(0, d + bias - 0.38) * 95
    bg[i] = Math.max(0, 1.62 - d - bias) * 95
  }
  const relax = (i: number, j: number) => {
    const a = i * 4,
      b = j * 4
    const g = data[a + 1] - data[b + 1]
    const edge =
      Math.abs(g) * 0.78 + 2.6 * (Math.abs(data[a] - data[b] - g) + Math.abs(data[a + 2] - data[b + 2] - g))
    const cost = 0.76 + Math.min(111, Math.max(0, edge - 14))
    fg[i] = Math.min(fg[i], fg[j] + cost)
    bg[i] = Math.min(bg[i], bg[j] + cost)
  }
  for (let i = 0; i < n; i++) {
    if (dist[i] >= 4) continue
    if (i >= w) relax(i, i - w)
    if (i % w) relax(i, i - 1)
  }
  for (let i = n - 1; i >= 0; i--) {
    if (dist[i] >= 4) continue
    if (i < n - w) relax(i, i + w)
    if ((i + 1) % w) relax(i, i + 1)
  }
  for (let i = 0; i < n; i++) data[i * 4 + 3] = 128 + 12 * (bg[i] - fg[i])
  // Remove tiny isolated islands in both directions without bridging
  // the larger gaps between fingers. Reuse the scratch buffers.
  const queue = fg,
    seen = bg
  seen.fill(0)
  const threshold = Math.max(6, n * 0.00065)
  for (let i = 0; i < n; i++) {
    if (seen[i] || dist[i] >= 4) continue
    const value = data[4 * i + 3] >= 128
    let size = 1,
      exterior = false
    queue[0] = i
    seen[i] = 1
    for (let j = 0; j < size; j++) {
      const k = queue[j]
      const column = k % w
      for (let dir = 0; dir < 4; dir++) {
        if ((dir === 0 && column === w - 1) || (dir === 1 && column === 0)) {
          exterior = true
          continue
        }
        const next = k + (dir === 0 ? 1 : dir === 1 ? -1 : dir === 2 ? w : -w)
        if (next < 0 || next >= n || dist[next] >= 4) {
          exterior = true
          continue
        }
        if (seen[next] || value !== data[4 * next + 3] >= 128) continue
        queue[size++] = next
        seen[next] = 1
      }
    }
    if (size < threshold && (!exterior || value))
      for (let j = 0; j < size; j++) data[queue[j] * 4 + 3] = value ? 0 : 255
  }
}

export class HandMatte {
  private raw = document.createElement('canvas').getContext('2d', { alpha: false })!
  private low = document.createElement('canvas').getContext('2d', { alpha: false, willReadFrequently: true })!
  readonly camera = new CanvasTexture(this.raw.canvas)
  readonly guide = new DataTexture(new Uint8Array(4), 1, 1)
  mirrored = false
  private seen = -Infinity
  private holdMs = 105
  private hist = new Float32Array(4096 * 10)
  private stamps = [new Float32Array(0), new Float32Array(0), new Float32Array(0)]
  constructor() {
    this.camera.flipY = false
    this.camera.generateMipmaps = false
    this.camera.minFilter = this.guide.magFilter = this.guide.minFilter = LinearFilter
  }
  reset() {
    this.seen = -Infinity
    this.holdMs = 105
  }
  clear() {
    this.reset()
    this.raw.clearRect(0, 0, this.raw.canvas.width, this.raw.canvas.height)
    this.low.clearRect(0, 0, this.low.canvas.width, this.low.canvas.height)
    this.guide.image.data?.fill(0)
    this.camera.dispose()
    this.guide.dispose()
  }
  opacity(t: number) {
    return Math.min(1, Math.max(0, 1 - (t - this.seen - this.holdMs) / 105))
  }
  rect(w: number, h: number) {
    return cover(w, h, this.raw.canvas.width, this.raw.canvas.height)
  }
  frame({ source, hands, mirrored }: CameraFrame) {
    const hand = hands[0]
    const now = performance.now()
    if (!hand) {
      this.holdMs = 105
      return
    }
    const gap = now - this.seen
    if (gap < 26) return
    // Keep the hand opaque between detections even at 5–10 Hz. An
    // explicit empty result still starts the normal short fade.
    if (gap < 255) this.holdMs = Math.min(230, Math.max(105, gap * 1.16, this.holdMs * 0.86))
    const ratio = Math.min(1, 960 / Math.max(source.width, source.height))
    const rw = Math.round(source.width * ratio),
      rh = Math.round(source.height * ratio)
    if (this.raw.canvas.width !== rw || this.raw.canvas.height !== rh) {
      this.camera.dispose()
      this.raw.canvas.width = rw
      this.raw.canvas.height = rh
    }
    this.raw.drawImage(source, 0, 0, rw, rh)
    const s = Math.min(1, 368 / Math.max(rw, rh))
    const w = Math.round(rw * s),
      h = Math.round(rh * s)
    if (this.guide.image.width !== w || this.guide.image.height !== h) {
      this.low.canvas.width = w
      this.low.canvas.height = h
      this.guide.dispose()
      this.stamps = this.stamps.map(() => new Float32Array(w * h))
    }
    this.low.drawImage(this.raw.canvas, 0, 0, w, h)
    const { data } = this.low.getImageData(0, 0, w, h)
    const [prior, fg, bg] = this.stamps
    const chroma = observeColor(data, w, h, hand)
    seed(prior, w, h, hand, chroma)
    separate(data, prior, fg, bg, w, h, chroma, this.hist)
    this.guide.image = { data: new Uint8Array(data.buffer), width: w, height: h }
    this.guide.needsUpdate = this.camera.needsUpdate = true
    this.seen = now
    this.mirrored = mirrored
  }
}
