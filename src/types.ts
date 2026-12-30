export interface RawHand {
  image: Float32Array
  world: Float32Array
  side: 'left' | 'right'
  confidence: number
}

export interface CameraFrame {
  source: HTMLCanvasElement
  mirrored: boolean
  frameId: number
  timeMs: number
  inferenceMs: number
  hands: RawHand[]
  /** The display is already ahead of this frame. Only the hands are news. */
  live?: boolean
}

export interface Point {
  x: number
  y: number
}

export type Tool = 'throw' | 'draw' | 'make' | 'ruler'
