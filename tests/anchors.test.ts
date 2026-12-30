import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Anchors } from '../src/tracking/anchors'

const width = 192,
  height = 128
const samples = new Uint8ClampedArray(width * height * 4)
const source = { width, height } as HTMLCanvasElement

beforeEach(() => {
  const ctx = { canvas: {}, drawImage() {}, getImageData: () => ({ data: samples }) }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

function frame(tracker: Anchors, ms: number, gray: (x: number, y: number) => number) {
  let i = 0
  for (let y = -height / 2; y < height / 2; y++) {
    for (let x = -width / 2; x < width / 2; x++, i += 4) {
      samples[i] = samples[i + 1] = samples[i + 2] = gray(x, y)
    }
  }
  tracker.update(source, ms)
}

function texture(x: number, y: number) {
  return (
    120 +
    49 * Math.sin(x * 0.56 + y * 0.37) +
    40 * Math.cos(x * 0.31 - y * 0.46) +
    29 * Math.sin(x * y * 0.025 + x * 0.21 - y * 0.73)
  )
}

test('camera motion and exposure change keep the same unclipped normalized target', () => {
  const a = new Anchors()
  frame(a, 0, texture)
  const target = a.acquire(0.5, 0.5)
  for (let i = 1; i <= 5; i++) {
    frame(a, i * 33, (x, y) => texture(x - 5 * i, y + 3 * i) * 0.76 + 36)
    expect(target.x * width).toBeCloseTo(width / 2 + i * 5, 0)
    expect(target.y * height).toBeCloseTo(height / 2 - i * 3, 0)
    expect(target.confidence).toBeGreaterThan(0.5)
  }
})

test('the local object and a wall can move independently, including a change in scale', () => {
  const a = new Anchors()
  const scene = (i: number) => (x: number, y: number) => {
    const u = (x - i * 3) / (1 + i * 0.03),
      v = y / (1 + i * 0.03)
    return Math.hypot(u, v) < 24 ? texture(u, v) : texture(x + i * 2, y - i)
  }
  frame(a, 0, scene(0))
  const local = a.acquire(0.5, 0.5),
    wall = a.acquire(0.25, 0.5)
  for (let i = 1; i <= 6; i++) frame(a, i * 33, scene(i))
  expect(Math.abs(local.x * width - (width / 2 + 18))).toBeLessThan(1)
  expect(local.scale).toBeGreaterThan(1.08)
  expect(Math.abs(wall.x * width - (width / 4 - 12))).toBeLessThan(1)
})

test('occlusion holds the last position, then reacquires the original patch', () => {
  const a = new Anchors()
  frame(a, 0, texture)
  const target = a.acquire(0.5, 0.5)
  for (let i = 1; i <= 5; i++) {
    // Cover with a flat surface, then unrelated moving texture.
    frame(a, 33 * i, (x, y) => (i < 3 ? 80 : (((x + 2 * i) * 31) ^ (y * 59)) & 255))
  }
  expect(target.x).toBe(0.5)
  expect(target.y).toBe(0.5)
  expect(target.confidence).toBeLessThan(0.2)
  frame(a, 198, (x, y) => texture(x + 6, y - 4))
  expect(target.x * width).toBeCloseTo(width / 2 - 6, 0)
  expect(target.confidence).toBeGreaterThan(0.5)
  a.release(target)
  const snapshot = { ...target }
  frame(a, 231, texture)
  expect(target).toEqual(snapshot)
})

test('a blank wall or a reset cannot acquire unrelated features', () => {
  const a = new Anchors()
  frame(a, 0, () => 128)
  const wall = a.acquire(0.4, 0.7)
  frame(a, 30, texture)
  expect(wall).toEqual({ x: 0.4, y: 0.7, scale: 1, confidence: 0 })
  const previous = a.acquire(0.5, 0.5)
  a.reset()
  expect(a.acquire(0.5, 0.5).confidence).toBe(0)
  frame(a, 60, (x, y) => texture(x - 6, y))
  expect(previous.x).toBe(0.5)
})
