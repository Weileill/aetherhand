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
}

export interface Point {
  x: number
  y: number
}

export type Spell = 'lightning' | 'cut' | 'shield' | 'orb' | 'sigil' | 'menu' | 'record'
