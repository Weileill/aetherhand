import { expect, test, vi } from 'vitest'
import { FrameRing } from '../src/camera/frames'
import { openCamera } from '../src/camera/stream'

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
