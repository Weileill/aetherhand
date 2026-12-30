import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import binary from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { DepthJob, DepthMap } from './depth'
import { clamp } from '../game/flight'

const worker = self as unknown as DedicatedWorkerGlobalScope
const probe = new OffscreenCanvas(12, 16).getContext('2d', { willReadFrequently: true })!
let engine: InferenceSession
let ctx: OffscreenCanvasRenderingContext2D
let previous: DepthMap | undefined
let prevGreen: Uint8Array | undefined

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

async function predict({ image, hand, time }: Extract<DepthJob, { image: ImageBitmap }>) {
  const { width: w, height: h } = image
  if (!ctx || ctx.canvas.width !== w || ctx.canvas.height !== h) {
    ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
    previous = undefined
  }
  const count = w * h
  ctx.drawImage(image, 0, 0)
  probe.drawImage(image, 0, 0, 12, 16)
  const luma = new Uint8Array(12 * 16)
  const thumbnail = probe.getImageData(0, 0, 12, 16).data
  for (let i = 0; i < luma.length; i++) luma[i] = thumbnail[i * 4 + 1]
  const rgba = ctx.getImageData(0, 0, w, h).data
  const ignore = hand && mask(hand, w, h)
  const rgb = new Float32Array(3 * count)
  for (let i = 0; i < count; i++) {
    rgb[i] = (rgba[4 * i] / 255 - 0.485) / 0.229
    rgb[i + count] = (rgba[4 * i + 1] / 255 - 0.456) / 0.224
    rgb[i + count * 2] = (rgba[4 * i + 2] / 255 - 0.406) / 0.225
  }
  const input = new Tensor('float32', rgb, [1, 3, h, w])
  const outputs = await engine.run({ pixel_values: input })
  const raw = outputs.predicted_depth.data as Float32Array
  // Relative inverse depth has an arbitrary scale and shift. Map robust
  // scene percentiles to playable distances, excluding the holding hand.
  const distribution = []
  for (let i = 0; i < count; i += 5)
    if (!ignore?.[i * 4 + 3] && Number.isFinite(raw[i])) distribution.push(raw[i])
  distribution.sort((a, b) => a - b)
  const far = distribution[Math.floor(0.04 * distribution.length)]
  const range = distribution[Math.floor(0.968 * distribution.length)] - far
  const distance = new Float32Array(count)
  const green = new Uint8Array(count)
  const old = previous && time - previous.time < 1200 ? previous.distance : undefined
  if (range > 0.18 && distribution.length > count * 0.03) {
    for (let i = 0; i < count; i++) {
      if (ignore?.[i * 4 + 3] || !Number.isFinite(raw[i])) continue
      green[i] = rgba[4 * i + 1]
      const disparity = clamp((raw[i] - far) / range, 0, 1.25)
      const d = 1 / (0.215 + 0.99 * disparity)
      const before = old?.[i]
      // Only mix similar depths at photometrically stable pixels.
      distance[i] =
        before && Math.abs(before - d) < 0.3 * d && Math.abs(prevGreen![i] - green[i]) < 15
          ? 0.38 * before + 0.62 * d
          : d
    }
  }
  input.dispose()
  outputs.predicted_depth.dispose()
  prevGreen = green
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
