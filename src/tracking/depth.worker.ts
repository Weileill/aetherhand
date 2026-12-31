import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import binary from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { DepthJob, DepthMap } from './depth'
import { Calibration, Overlap, metres as toMetres } from './scale'

const worker = self as unknown as DedicatedWorkerGlobalScope
const probe = new OffscreenCanvas(12, 16).getContext('2d', { willReadFrequently: true })!
let engine: InferenceSession
let ctx: OffscreenCanvasRenderingContext2D
let previous: DepthMap | undefined
let prevGreen: Uint8Array | undefined
const calibration = new Calibration()
// Jobs are serialized. Reuse the image-sized work buffers across scans.
let rgb: Float32Array, distribution: Float32Array
const channel = (mean: number, std: number) =>
  Float32Array.from({ length: 256 }, (_, i) => (i / 255 - mean) / std)
const red = channel(0.485, 0.229),
  green = channel(0.456, 0.224),
  blue = channel(0.406, 0.225)

// Paint the silhouette out of the collision buffer. Include the forearm
// behind the wrist, which otherwise becomes a near obstacle on a flick.
function mask(hand: Float32Array, w: number, h: number) {
  const x = (i: number) => hand[i * 3] * w,
    y = (i: number) => hand[i * 3 + 1] * h
  const radius = Math.max(Math.hypot(x(0) - x(9), y(0) - y(9)), Math.hypot(x(5) - x(17), y(5) - y(17)))
  ctx.clearRect(0, 0, w, h)
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.lineWidth = radius * 1.18
  ctx.beginPath()
  ctx.moveTo(x(9), y(9))
  ctx.lineTo(x(0), y(0))
  ctx.lineTo(x(0) * 2.7 - x(9) * 1.7, y(0) * 2.7 - y(9) * 1.7)
  ctx.stroke()
  ctx.lineWidth = Math.max(5, radius * 0.36)
  ctx.beginPath()
  for (const base of [1, 5, 9, 13, 17]) {
    ctx.moveTo(x(0), y(0))
    for (let j = base; j < base + 4; j++) ctx.lineTo(x(j), y(j))
  }
  ctx.stroke()
  return ctx.getImageData(0, 0, w, h).data
}

// Median of the network output on the back of the hand or the palm.
function onPalm(raw: Float32Array, hand: Float32Array, w: number, h: number) {
  const values = []
  for (const i of [0, 5, 9, 13, 17]) {
    // Stay inside of the silhouette: halfway towards the middle knuckle.
    const x = Math.floor(((hand[3 * i] + hand[27] + hand[0]) / 3) * w),
      y = Math.floor(((hand[3 * i + 1] + hand[28] + hand[1]) / 3) * h)
    if (x >= 0 && y >= 0 && x < w && y < h && Number.isFinite(raw[y * w + x])) values.push(raw[y * w + x])
  }
  return values.length < 3 ? 0 : values.sort((a, b) => a - b)[values.length >> 1]
}

async function predict({ image, hand, metres, time }: Extract<DepthJob, { image: ImageBitmap }>) {
  const { width: w, height: h } = image
  if (!ctx || ctx.canvas.width !== w || ctx.canvas.height !== h) {
    ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
    previous = undefined
    rgb = new Float32Array(3 * w * h)
    distribution = new Float32Array(Math.ceil((w * h) / 5))
  }
  const count = w * h
  ctx.drawImage(image, 0, 0)
  probe.drawImage(image, 0, 0, 12, 16)
  const luma = new Uint8Array(12 * 16)
  const thumbnail = probe.getImageData(0, 0, 12, 16).data
  for (let i = 0; i < luma.length; i++) luma[i] = thumbnail[i * 4 + 1]
  const rgba = ctx.getImageData(0, 0, w, h).data
  const ignore = hand && mask(hand, w, h)
  const current = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    current[i] = rgba[4 * i + 1]
    rgb[i] = red[rgba[4 * i]]
    rgb[i + count] = green[current[i]]
    rgb[i + count * 2] = blue[rgba[4 * i + 2]]
  }
  const input = new Tensor('float32', rgb, [1, 3, h, w])
  const outputs = await engine.run({ pixel_values: input }).finally(() => input.dispose())
  const raw = outputs.predicted_depth.data as Float32Array
  let valid = 0
  for (let i = 0; i < count; i += 5)
    if (!ignore?.[i * 4 + 3] && Number.isFinite(raw[i])) distribution[valid++] = raw[i]
  const distance = new Float32Array(count)
  const old = previous && time - previous.time < 4500 ? previous.distance : undefined
  const steady = (i: number) => old && old[i] && Math.abs(prevGreen![i] - current[i]) < 15
  if (valid > count * 0.03) {
    distribution.subarray(0, valid).sort()
    const overlap = new Overlap()
    if (old)
      for (let i = 0; i < count; i += 3)
        if (!ignore?.[i * 4 + 3] && Number.isFinite(raw[i]) && steady(i)) overlap.add(raw[i], 1 / old[i])
    const palm = hand && metres ? onPalm(raw, hand, w, h) : 0
    const fit = calibration.next(
      distribution[Math.floor(0.968 * valid)],
      overlap.fit(count * 0.09),
      palm ? { raw: palm, metres: metres! } : undefined,
    )
    if (fit) {
      for (let i = 0; i < count; i++) {
        if (ignore?.[i * 4 + 3] || !Number.isFinite(raw[i])) continue
        const d = toMetres(raw[i], fit)
        // Only mix similar depths at photometrically stable pixels.
        distance[i] = steady(i) && Math.abs(old![i] - d) < 0.3 * d ? 0.38 * old![i] + 0.62 * d : d
      }
    }
  }
  outputs.predicted_depth.dispose()
  prevGreen = current
  previous = { width: w, height: h, time, distance, luma }
  worker.postMessage(previous)
}

worker.onmessage = async ({ data }: MessageEvent<DepthJob>) => {
  try {
    if ('base' in data) {
      env.wasm.numThreads = 1
      env.wasm.wasmPaths = { wasm: new URL(binary, self.location.href).href }
      engine = await InferenceSession.create(data.base + 'models/depth-anything-v2-small.onnx', {
        executionProviders: ['wasm'],
      })
      worker.postMessage('ready')
    } else await predict(data)
  } catch (e) {
    worker.postMessage({ error: String(e) })
  } finally {
    if ('image' in data) data.image.close()
  }
}
