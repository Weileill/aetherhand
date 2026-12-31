import type { Point } from '../types'

/** Extrapolate a held object from real samples only. A short regression
 * suppresses fingertip noise. Require consistent motion on both sides of
 * the midpoint so one bad landmark cannot launch an object. */
export function coast<T extends { time: number }>(
  samples: readonly T[],
  position: (s: T) => Point,
  center: Point,
  size: number,
  time: number,
) {
  const last = samples.at(-1)
  if (!last || size <= 0) return
  const missing = time - last.time
  if (missing <= 0 || missing > 190) return
  let start = samples.length - 1
  while (start > 0 && last.time - samples[start - 1].time <= 145) start--
  const count = samples.length - start
  const span = last.time - samples[start].time
  if (count < 3 || span < 45) return
  const a = position(samples[start]),
    b = position(samples[start + Math.floor(count / 2)]),
    c = position(last)
  const dx = c.x - a.x,
    dy = c.y - a.y
  const travel = Math.hypot(dx, dy)
  if (travel < size * 0.05 || travel > size * 1.7) return
  const progress = ((b.x - a.x) * dx + (b.y - a.y) * dy) / (travel * travel)
  if (progress < 0.09 || progress > 0.94) return

  let sx = 0,
    sy = 0,
    st = 0,
    stt = 0,
    sxt = 0,
    syt = 0
  for (let i = start; i < samples.length; i++) {
    const sample = samples[i]
    const p = position(sample)
    const t = sample.time - last.time
    st += t
    stt += t * t
    sx += p.x
    sy += p.y
    sxt += p.x * t
    syt += p.y * t
  }
  const variance = stt - (st * st) / count
  if (variance <= 0) return
  const vx = (sxt - (sx * st) / count) / variance
  const vy = (syt - (sy * st) / count) / variance
  const speed = Math.hypot(vx, vy)
  if (speed < 0.0005 * size) return
  // Milliseconds of effective travel. Decay and cap it at half a palm.
  const dt = Math.min(105 * -Math.expm1(-Math.min(missing, 135) / 105), (size * 0.5) / speed)
  return {
    point: { x: center.x + vx * dt, y: center.y + vy * dt },
    missing,
    speed: (speed * 1000) / size,
    rise: (-vy * 1000) / size,
  }
}
