import type { Quaternion } from 'three'
import { Turn, type Sensor } from '../game/space'

/** Normalized coordinates in the original, uncropped and unmirrored image.
 * A point that left the picture keeps its position outside of 0 to 1. */
export interface Anchor {
  x: number
  y: number
  scale: number
  confidence: number
  /** Clockwise roll in the image since acquisition, in radians. */
  angle?: number
}

/** Rotation of the camera when a frame was taken. */
export interface Sight {
  pose: Quaternion
  sensor: Sensor
}

interface Plane {
  w: number
  h: number
  data: Uint8Array
}

interface Patch {
  reference: Uint8Array
  values: Float32Array
  radius: number
  mean: number
  length: number
}

interface Feature {
  dx: number
  dy: number
  fine: Patch
  coarse: Patch
  weight: number
  x: number
  y: number
  score: number
}

interface Track {
  anchor: Anchor
  features: Feature[]
  x: number
  y: number
  vx: number
  vy: number
  a: number
  b: number
  lastSeen: number
  /** Camera rotation and position in the image at the last sighting. */
  pose?: Quaternion
  seen: { x: number; y: number }
}

function plane(w: number, h: number): Plane {
  return { w, h, data: new Uint8Array(w * h) }
}

// Store only small neighbourhoods, not a sequence of camera frames.
function patch({ data, w, h }: Plane, x: number, y: number, radius: number) {
  const reference = new Uint8Array(225)
  for (let j = 0; j < 15; j++) {
    const row = Math.min(h - 1, Math.max(0, y + j - 7)) * w
    for (let i = 0; i < 15; i++) {
      reference[15 * j + i] = data[row + Math.min(w - 1, Math.max(0, x + i - 7))]
    }
  }
  const p = { reference, radius, values: new Float32Array((2 * radius + 1) ** 2), mean: 0, length: 0 }
  if (warp(p, 1, 0)) return p
}

// Sample the original texture under the latest estimated zoom and roll.
// Zero-mean unit normalization rejects uniform areas and tolerates exposure.
function warp(patch: Patch, a: number, b: number) {
  const { reference, values, radius } = patch
  const inverse = 1 / (a * a + b * b)
  let n = 0,
    sum = 0,
    squares = 0
  for (let j = -radius; j <= radius; j++) {
    for (let i = -radius; i <= radius; i++) {
      const x = Math.max(0, Math.min(13.999, 7 + (a * i + b * j) * inverse))
      const y = Math.max(0, Math.min(13.999, 7 + (a * j - b * i) * inverse))
      const u = x % 1,
        v = y % 1,
        k = Math.floor(y) * 15 + Math.floor(x)
      const value =
        (reference[k] * (1 - u) + reference[k + 1] * u) * (1 - v) +
        (reference[k + 15] * (1 - u) + reference[k + 16] * u) * v
      sum += value
      squares += value * value
      values[n++] = value
    }
  }
  const length = Math.sqrt(squares - (sum * sum) / n)
  if (length < 4 * (2 * radius + 1)) return false
  patch.mean = sum / n
  patch.length = length
  for (let i = 0; i < n; i++) values[i] = (values[i] - sum / n) / length
  return true
}

function correlation({ data, w }: Plane, { values, radius, mean, length }: Patch, x: number, y: number) {
  let n = 0,
    sum = 0,
    squares = 0,
    dot = 0
  for (let j = y - radius; j <= y + radius; j++) {
    let i = j * w + x - radius
    for (const end = i + 2 * radius + 1; i < end; i++) {
      const v = data[i]
      sum += v
      squares += v * v
      dot += values[n++] * v
    }
  }
  const energy = squares - (sum * sum) / n
  if (energy <= 9 * n) return 0
  const magnitude = Math.sqrt(energy)
  // Disambiguate smooth gradients with identical normalized textures,
  // keeping the penalties small enough to allow automatic exposure.
  return (
    dot / magnitude -
    Math.min(0.08, Math.abs(sum / n - mean) * 0.002) -
    Math.min(0.06, Math.abs(magnitude / length - 1) * 0.09)
  )
}

// A long straight edge gives no information along its tangent. Prefer
// patches with gradients in both axes (smaller eigenvalue of the tensor).
function texture({ data, w }: Plane, x: number, y: number) {
  let xx = 0,
    xy = 0,
    yy = 0
  for (let j = y - 3; j <= y + 3; j++) {
    for (let i = j * w + x - 3; i <= j * w + x + 3; i++) {
      const gx = data[i + 1] - data[i - 1],
        gy = data[i + w] - data[i - w]
      xx += gx * gx
      yy += gy * gy
      xy += gx * gy
    }
  }
  return (xx + yy - Math.hypot(xx - yy, 2 * xy)) / 98
}

function featuresAt(image: Plane, coarse: Plane, x: number, y: number) {
  const features: Feature[] = []
  function pick(cx: number, cy: number, step: number) {
    let best = 8,
      u = -1,
      v = -1
    for (let j = -2; j <= 2; j++) {
      for (let i = -2; i <= 2; i++) {
        const px = Math.round(cx + i * step),
          py = Math.round(cy + j * step)
        if (px < 8 || py < 8 || px >= image.w - 8 || py >= image.h - 8) continue
        const score = texture(image, px, py) / (1 + 0.2 * (i * i + j * j))
        if (score > best && !features.some((f) => (px - f.x) ** 2 + (py - f.y) ** 2 < 25)) {
          best = score
          u = px
          v = py
        }
      }
    }
    if (u < 0) return
    const fine = patch(image, u, v, 5),
      small = patch(coarse, u >> 1, v >> 1, 3)
    if (!fine || !small) return
    const dx = u - x,
      dy = v - y
    features.push({
      dx,
      dy,
      x: u,
      y: v,
      fine,
      coarse: small,
      score: 1,
      weight: 1 / (1 + (dx * dx + dy * dy) / 60),
    })
  }
  pick(x, y, 1.5)
  // Concentrate on the local object. Widen the baseline only when aiming
  // at a plain surface, where the nearest stable detail may be farther away.
  for (const r of [5, 11, 21, 36]) {
    for (let i = 0; i < 4; i++) {
      const angle = Math.PI * (i / 2 + (r === 11 ? 0 : 0.25))
      const distance = r === 11 ? r : r * Math.SQRT2
      pick(x + Math.cos(angle) * distance, y + Math.sin(angle) * distance, r / 4)
      if (features.length >= 8) return features
    }
    if (features.length >= 6) break
  }
  return features
}

function peak(left: number, mid: number, right: number) {
  if (mid >= 0.9999 || left > mid || right > mid) return 0
  return (right - left) / Math.max(1e-6, 2 * (2 * mid - left - right))
}

const recoveryRadius = 12
const search = new Float32Array((2 * recoveryRadius + 1) ** 2)

function match(image: Plane, coarse: Plane, f: Feature, px: number, py: number, radius: number) {
  f.score = 0
  const left = Math.max(4, Math.round(px * 0.5) - radius)
  const right = Math.min(coarse.w - 5, Math.round(px * 0.5) + radius)
  const top = Math.max(4, Math.round(py * 0.5) - radius)
  const bottom = Math.min(coarse.h - 5, Math.round(py * 0.5) + radius)
  let length = 0
  for (let j = top; j <= bottom; j++) {
    for (let i = left; i <= right; i++) {
      search[length++] = correlation(coarse, f.coarse, i, j)
    }
  }
  // Odd-pixel translations can shift the strongest coarse peak. Refine
  // several separated peaks before rejecting ambiguous repeated textures.
  const width = right - left + 1
  let x = 0,
    y = 0,
    high = 0,
    best = 0,
    other = 0
  for (let candidate = 0; candidate < 3; candidate++) {
    let value = 0.47,
      index = -1
    for (let i = 0; i < length; i++) {
      if (search[i] > value) {
        value = search[i]
        index = i
      }
    }
    if (index < 0 || 0.28 * value + 0.72 < best - 0.025) break
    const cx = left + (index % width),
      cy = top + Math.floor(index / width)
    for (let j = Math.max(top, cy - 2); j <= Math.min(bottom, cy + 2); j++) {
      for (let i = Math.max(left, cx - 2); i <= Math.min(right, cx + 2); i++) {
        search[(j - top) * width + i - left] = 0
      }
    }
    let peakX = 0,
      peakY = 0,
      fine = 0
    for (let j = cy * 2 - 2; j <= cy * 2 + 3; j++) {
      for (let i = cx * 2 - 2; i <= cx * 2 + 3; i++) {
        const score = correlation(image, f.fine, i, j)
        if (score > fine) {
          fine = score
          peakX = i
          peakY = j
        }
      }
    }
    const prior = Math.min(0.04, 0.0008 * ((peakX - px) ** 2 + (peakY - py) ** 2))
    const score = 0.28 * value + 0.72 * fine - prior
    if (score > best) {
      other = best
      best = score
      high = fine
      x = peakX
      y = peakY
    } else other = Math.max(other, score)
  }
  const nearPrediction = (x - px) ** 2 + (y - py) ** 2 < 6
  if (high < 0.62 || (best - other < 0.012 && !nearPrediction)) return
  f.x = x + peak(correlation(image, f.fine, x - 1, y), high, correlation(image, f.fine, x + 1, y))
  f.y = y + peak(correlation(image, f.fine, x, y - 1), high, correlation(image, f.fine, x, y + 1))
  f.score = Math.min(1, best)
}

function lose(t: Track) {
  t.anchor.confidence *= 0.65
}

function follow(t: Track, image: Plane, coarse: Plane, timeMs: number, sight?: Sight) {
  // Start from the measured rotation of the phone. It carries the point while
  // the patch is hidden, blurred or out of the picture. Without a sensor the
  // last position is kept.
  if (sight && t.pose) {
    const moved = new Turn(t.pose, sight.pose, sight.sensor).at(t.seen)
    t.anchor.x = moved?.x ?? -9
    t.anchor.y = moved?.y ?? 0.5
    t.x = t.anchor.x * image.w
    t.y = t.anchor.y * image.h
    if (t.x < 0 || t.y < 0 || t.x > image.w || t.y > image.h) return lose(t)
  }
  const gap = timeMs - t.lastSeen
  const dt = Math.min(75, Math.max(0, gap))
  const radius = gap > 100 ? recoveryRadius : 7
  const { features, anchor } = t
  for (const f of features) {
    if (!warp(f.fine, t.a, t.b) || !warp(f.coarse, t.a, t.b)) {
      f.score = 0
      continue
    }
    const u = t.a * f.dx - t.b * f.dy,
      v = t.b * f.dx + t.a * f.dy
    match(image, coarse, f, t.x + t.vx * dt + u, t.y + t.vy * dt + v, radius)
    if (!f.score) continue
    f.x -= u
    f.y -= v
  }

  // Each patch votes for the centre. Ignore patches that moved with an
  // occluder or the background instead of the selected object.
  const agree = (p: Feature, q: Feature) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 < 8
  let leader: Feature | undefined,
    votes = 0
  for (const p of features) {
    if (!p.score) continue
    let weight = 0
    for (const q of features) if (q.score && agree(p, q)) weight += q.score * q.weight
    if (weight > votes) {
      leader = p
      votes = weight
    }
  }
  const good = features.filter((f) => leader && f.score && agree(leader, f))
  const quality = good.reduce((s, p) => s + p.score, 0) / (good.length || 1)
  // A small target can lose peripheral patches against the moving scene.
  // Trust its centre alone only while it agrees with the motion history.
  const centre =
    good.length === 1 &&
    gap < 100 &&
    good[0].weight > 0.79 &&
    Math.hypot(good[0].x - t.x - t.vx * dt, good[0].y - t.y - t.vy * dt) < 2
  const required = gap > 100 ? 0.81 : good.length <= 2 ? 0.78 : 0.68
  if ((!centre && good.length < 2) || quality < required) return lose(t)

  // Weighted least-squares similarity transform, relative to acquisition.
  let x = 0,
    y = 0,
    dx = 0,
    dy = 0
  for (const f of good) {
    const weight = (f.score * f.weight) / votes
    x += f.x * weight
    y += f.y * weight
    dx += f.dx * weight
    dy += f.dy * weight
  }
  let dot = 0,
    cross = 0,
    spread = 0
  for (const f of good) {
    const u = f.dx - dx,
      v = f.dy - dy
    const weight = (f.score * f.weight * good.length) / votes
    dot += weight * (u * (f.x - x) + v * (f.y - y))
    cross += weight * (u * (f.y - y) - v * (f.x - x))
    spread += weight * (u * u + v * v)
  }
  // A short or one-sided baseline makes scale especially sensitive to noise.
  const regularized = spread + 12 + (dx * dx + dy * dy) * 0.5
  const da = dot / regularized,
    db = cross / regularized
  const scale = Math.hypot(t.a + da, t.b + db)
  if (scale < 0.5 || scale > 2.5 || Math.hypot(da, db) > 0.24) return lose(t)
  x -= da * dx - db * dy
  y -= db * dx + da * dy
  const elapsed = Math.max(gap, 12)
  t.vx = gap > 0 && gap < 100 ? (0.65 * (x - t.x)) / elapsed + 0.35 * t.vx : 0
  t.vy = gap > 0 && gap < 100 ? (0.65 * (y - t.y)) / elapsed + 0.35 * t.vy : 0
  t.x = x
  t.y = y
  t.a += da
  t.b += db
  t.lastSeen = timeMs
  // The centre can leave the frame while peripheral patches are still
  // visible. Preserve that position so a mark never sticks to the edge.
  anchor.x = x / image.w
  anchor.y = y / image.h
  t.pose = sight?.pose
  t.seen = { x: anchor.x, y: anchor.y }
  anchor.scale += (scale - anchor.scale) * 0.45
  anchor.angle = Math.atan2(t.b, t.a)
  anchor.confidence = quality * Math.min(1, good.length / 3)
}

export class Anchors {
  private tracks = new Map<Anchor, Track>()
  private source?: HTMLCanvasElement | HTMLVideoElement
  private sampled = -Infinity
  private time = 0
  private sight?: Sight
  private context?: CanvasRenderingContext2D
  private image = plane(0, 0)
  private coarse = plane(0, 0)

  update(source: HTMLCanvasElement | HTMLVideoElement, timeMs: number, sight?: Sight) {
    const small =
      'videoWidth' in source
        ? Math.min(source.videoWidth, source.videoHeight)
        : Math.min(source.width, source.height)
    if (small < 16) return
    this.source = source
    this.time = timeMs
    this.sight = sight
    if (!this.tracks.size) return
    // Optical matching needs a CPU readback. Between matches keep up
    // with a 60 Hz camera using only the latest rotation measurement.
    if (timeMs - this.sampled < 27 && (sight || this.tracks.size > 2)) {
      if (!sight) return
      for (const t of this.tracks.values()) {
        if (!t.pose) continue
        const p = new Turn(t.pose, sight.pose, sight.sensor).at(t.seen)
        t.anchor.x = p?.x ?? -9
        t.anchor.y = p?.y ?? 0.5
      }
      return
    }
    this.read()
    for (const t of this.tracks.values()) follow(t, this.image, this.coarse, timeMs, sight)
  }

  acquire(x: number, y: number): Anchor {
    x = Math.max(0, Math.min(1, x))
    y = Math.max(0, Math.min(1, y))
    const anchor = { x, y, scale: 1, confidence: 0 }
    if (!this.source) return anchor
    if (this.sampled !== this.time) this.read()
    const u = x * this.image.w,
      v = y * this.image.h
    const features = featuresAt(this.image, this.coarse, u, v)
    if (features.length >= 2) anchor.confidence = Math.min(1, features.length / 3)
    // A blank wall has nothing to follow, but it still turns with the phone.
    else if (!this.sight) return anchor
    this.tracks.set(anchor, {
      anchor,
      features,
      x: u,
      y: v,
      vx: 0,
      vy: 0,
      a: 1,
      b: 0,
      lastSeen: this.time,
      pose: this.sight?.pose,
      seen: { x, y },
    })
    return anchor
  }

  release(anchor: Anchor) {
    this.tracks.delete(anchor)
  }

  reset() {
    this.tracks.clear()
    this.source = undefined
    this.sampled = -Infinity
    this.sight = undefined
    this.context = undefined
    this.image = plane(0, 0)
    this.coarse = plane(0, 0)
  }

  private read() {
    const source = this.source!
    const width = 'videoWidth' in source ? source.videoWidth : source.width
    const height = 'videoHeight' in source ? source.videoHeight : source.height
    this.sampled = this.time
    const ratio = Math.min(1, 320 / Math.max(width, height))
    const w = Math.round((width * ratio) / 2) * 2
    const h = Math.round((height * ratio) / 2) * 2
    if (w < 16 || h < 16) return
    this.context ??= document.createElement('canvas').getContext('2d', {
      willReadFrequently: true,
      alpha: false,
    })!
    const ctx = this.context
    if (w !== this.image.w || h !== this.image.h) {
      for (const target of this.tracks.keys()) target.confidence = 0
      this.tracks.clear()
      ctx.canvas.width = w
      ctx.canvas.height = h
      ctx.imageSmoothingQuality = 'medium'
      this.image = plane(w, h)
      this.coarse = plane(w / 2, h / 2)
    }
    ctx.drawImage(source, 0, 0, w, h)
    const rgba = ctx.getImageData(0, 0, w, h).data
    const gray = this.image.data
    for (let i = 0; i < gray.length; i++) {
      const j = i * 4
      gray[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8
    }
    let k = 0
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const i = y * w + x
        this.coarse.data[k++] = (gray[i] + gray[i + 1] + gray[i + w] + gray[i + w + 1]) >> 2
      }
    }
  }
}
