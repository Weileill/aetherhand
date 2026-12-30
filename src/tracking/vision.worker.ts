import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import type { RawHand } from '../types'
import type { VisionReply, VisionRequest } from './messages'

const worker = self as unknown as DedicatedWorkerGlobalScope
let detector: HandLandmarker

function pack(points: { x: number; y: number; z: number }[]) {
  const data = new Float32Array(points.length * 3)
  for (let i = 0; i < points.length; i++) {
    data[3 * i] = points[i].x
    data[3 * i + 1] = points[i].y
    data[3 * i + 2] = points[i].z
  }
  return data
}

function reply(message: VisionReply) {
  worker.postMessage(message)
}

worker.onmessage = async ({ data }: MessageEvent<VisionRequest>) => {
  try {
    if (data.type === 'init') {
      const files = await FilesetResolver.forVisionTasks(data.base + 'wasm', true)
      detector = await HandLandmarker.createFromOptions(files, {
        baseOptions: {
          modelAssetPath: data.base + 'models/hand_landmarker.task',
          delegate: data.delegate,
        },
        runningMode: 'VIDEO',
        numHands: data.hands,
        minHandDetectionConfidence: 0.35,
        minHandPresenceConfidence: 0.38,
        minTrackingConfidence: 0.35,
      })
      reply({ type: 'ready' })
      return
    }

    const start = performance.now()
    const result = detector.detectForVideo(data.image, data.timeMs)
    const inferenceMs = performance.now() - start
    // Input is never mirrored. 1.5 reports the subject's own left/right.
    const hands = result.landmarks.map((points, index): RawHand => {
      const category = result.handedness[index][0]
      return {
        image: pack(points),
        world: pack(result.worldLandmarks[index]),
        side: category.categoryName === 'Left' ? 'left' : 'right',
        confidence: category.score,
      }
    })
    reply({ type: 'result', frameId: data.frameId, inferenceMs, hands })
  } catch (error) {
    reply({ type: 'error', reason: error instanceof Error ? error.message : String(error) })
  } finally {
    if (data.type === 'detect') data.image.close()
  }
}
