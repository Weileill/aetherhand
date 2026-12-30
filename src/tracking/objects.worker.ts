import { FilesetResolver, ObjectDetector } from '@mediapipe/tasks-vision'
import type { Detection, ObjectReply, ObjectRequest } from './objects'

const worker = self as unknown as DedicatedWorkerGlobalScope
let detector: ObjectDetector

function reply(message: ObjectReply) {
  worker.postMessage(message)
}

worker.onmessage = async ({ data }: MessageEvent<ObjectRequest>) => {
  try {
    if (data.type === 'init') {
      const files = await FilesetResolver.forVisionTasks(data.base + 'wasm', true)
      detector = await ObjectDetector.createFromOptions(files, {
        baseOptions: {
          modelAssetPath: data.base + 'models/efficientdet_lite0_int8.tflite',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        scoreThreshold: 0.38,
        maxResults: 12,
      })
      reply({ type: 'ready' })
      return
    }

    const { image, timeMs } = data
    const boxes: Detection[] = []
    const result = detector.detectForVideo(image, timeMs)
    for (const { boundingBox: box, categories } of result.detections) {
      const category = categories[0]
      if (!box || !category?.categoryName || category.categoryName === '???') continue
      // Model boxes are in pixels and can extend outside the source.
      const x = Math.max(0, box.originX / image.width)
      const y = Math.max(0, box.originY / image.height)
      const width = Math.min(1, (box.originX + box.width) / image.width) - x
      const height = Math.min(1, (box.originY + box.height) / image.height) - y
      if (width > 0 && height > 0) {
        boxes.push({ x, y, width, height, score: category.score, label: category.categoryName })
      }
    }
    reply({ type: 'result', boxes, timeMs })
  } catch (error) {
    reply({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  } finally {
    if (data.type === 'frame') data.image.close()
  }
}
