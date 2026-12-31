import { expect, test, vi } from 'vitest'
import { FrameRing } from '../src/camera/frames'
import { openCamera } from '../src/camera/stream'
import { matchesScene } from '../src/tracking/depth'

test('a delayed scan needs a stationary view, a recent scan can tolerate a crossing hand', () => {
  const luma = new Uint8Array(192).fill(115)
  const image = new Uint8ClampedArray(luma.length * 4).fill(118)
  expect(matchesScene(luma, image, true)).toBe(true)
  image.fill(210, 0, 24 * 4)
  expect(matchesScene(luma, image, true)).toBe(false)
  expect(matchesScene(luma, image, false)).toBe(true)
  image.fill(180)
  expect(matchesScene(luma, image, false)).toBe(false)
})

test('a slow inference keeps its exact image and jumps to the latest frame', () => {
  const ring = new FrameRing(() => ({ pixels: '' }))
  ring.write(0).pixels = 'one'
  const first = ring.take()!
  ring.write(33).pixels = 'two'
  ring.write(66).pixels = 'three'
  expect(ring.take()).toBeUndefined()
  expect(ring.finish(2)).toBeUndefined()
  expect(ring.finish(first.frameId)?.surface.pixels).toBe('one')

  const current = ring.take()!
  expect(current.frameId).toBe(3)
  expect(current.timeMs).toBe(66)
  for (let i = 4; i <= 20; i++) ring.write(i * 33).pixels = String(i)
  expect(first.surface.pixels).toBe('one')
  expect(ring.finish(first.frameId)).toBeUndefined()
  expect(ring.finish(current.frameId)?.surface.pixels).toBe('three')
  expect(ring.take()?.surface.pixels).toBe('20')
})

test.each(['fast', 'portrait', 'rotated', '30Hz', 'mismatched', 'legacy'] as const)(
  'locks one lens to a verified 720p format or falls back without reopening it (%s)',
  async (mode) => {
    const controller = new AbortController()
    const stop = vi.fn()
    const portrait = mode === 'portrait' || mode === 'rotated'
    const settings = {
      facingMode: 'environment',
      width: portrait ? 720 : 1280,
      height: portrait ? 1280 : 720,
      frameRate: 30,
    }
    const attempts: number[] = []
    const applyConstraints = vi.fn(async (c: MediaTrackConstraints) => {
      const fps = (c.frameRate as ConstrainDoubleRange).exact
      if (!fps) {
        expect(c.frameRate).toEqual({ ideal: 30, max: 30 })
        Object.assign(settings, { width: 640, height: 480, frameRate: 25 })
        return
      }
      attempts.push(fps)
      if (mode === 'rotated') {
        if ((c.width as ConstrainULongRange).exact !== 1280)
          throw new DOMException('Sensor dimensions required', 'OverconstrainedError')
        settings.frameRate = fps
        return
      }
      if (mode === 'legacy' || (mode === '30Hz' && fps === 60))
        throw new DOMException('Format not available', 'OverconstrainedError')
      settings.width = (c.width as ConstrainULongRange).exact!
      settings.height = (c.height as ConstrainULongRange).exact!
      settings.frameRate = fps
      if (mode === 'mismatched' && fps === 60) settings.width = 640
    })
    const track = { getSettings: () => ({ ...settings }), applyConstraints, stop }
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [track], getVideoTracks: () => [track] }))
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    vi.stubGlobal('document', { createElement: () => ({ play: vi.fn(), pause: vi.fn() }) })
    try {
      const result = await openCamera('environment', controller.signal)
      expect(getUserMedia).toHaveBeenCalledOnce()
      expect(getUserMedia).toHaveBeenCalledWith({
        audio: false,
        video: expect.objectContaining({ facingMode: { exact: 'environment' }, frameRate: { ideal: 60 } }),
      })
      const fast = mode === 'fast' || portrait
      expect(attempts).toEqual(mode === 'rotated' ? [60, 60] : fast ? [60] : [60, 30])
      expect(result.fps).toBe(fast ? 60 : mode === 'legacy' ? 25 : 30)
      if (mode !== 'legacy') {
        expect(settings.width).toBe(portrait ? 720 : 1280)
        expect(settings.height).toBe(portrait ? 1280 : 720)
      }
      controller.abort()
      expect(stop).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  },
)

test('permission granted after dismissal immediately closes the camera without starting video', async () => {
  const controller = new AbortController()
  const stop = vi.fn()
  const play = vi.fn()
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop }] }))
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  vi.stubGlobal('document', { createElement: () => ({ play, pause: vi.fn() }) })
  try {
    const pending = openCamera('user', controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(stop).toHaveBeenCalledOnce()
    expect(play).not.toHaveBeenCalled()
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }))
  } finally {
    vi.unstubAllGlobals()
  }
})
