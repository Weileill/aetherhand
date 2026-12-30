import type { RawHand } from '../types'

export type VisionRequest =
  | { type: 'init'; base: string; hands: 1 | 2; delegate: 'CPU' | 'GPU' }
  | { type: 'detect'; image: ImageBitmap; frameId: number; timeMs: number }

export type VisionReply =
  | { type: 'ready' }
  | { type: 'result'; frameId: number; inferenceMs: number; hands: RawHand[] }
  | { type: 'error'; reason: string }
