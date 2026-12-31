const hd = { width: 1280, height: 720 }
const vertical = { width: hd.height, height: hd.width }

function matches(settings: MediaTrackSettings, fps: number) {
  const { width, height, frameRate } = settings
  // Portrait devices can report the two dimensions in screen order.
  if (width && height && (Math.max(width, height) !== hd.width || Math.min(width, height) !== hd.height))
    return false
  return frameRate === undefined || Math.abs(frameRate - fps) < 0.1
}

/** Resolution and rate must be available together. Capability maxima alone
 * cannot tell us that, so try the actual format on the selected lens. */
async function configure(track: MediaStreamTrack, signal: AbortSignal) {
  const initial = track.getSettings()
  const portrait = (initial.height ?? 0) > (initial.width ?? 0)
  // Some phones rotate reported dimensions but take constraints in sensor order.
  const sizes = portrait ? [vertical, hd] : [hd]
  for (const fps of [60, 30]) {
    for (const { width, height } of sizes) {
      signal.throwIfAborted()
      try {
        await track.applyConstraints({
          width: { exact: width },
          height: { exact: height },
          frameRate: { exact: fps },
        })
        if (matches(track.getSettings(), fps)) return fps
      } catch (error) {
        signal.throwIfAborted()
        if (!(
          error instanceof Error &&
          ['OverconstrainedError', 'NotSupportedError', 'ConstraintNotSatisfiedError'].includes(error.name)
        ))
          throw error
      }
    }
  }
  // A legacy camera may only offer e.g. 640x480 at 25 Hz.
  signal.throwIfAborted()
  await track.applyConstraints({
    width: { ideal: sizes[0].width },
    height: { ideal: sizes[0].height },
    frameRate: { ideal: 30, max: 30 },
  })
  return 30
}

/** The caller owns the abort signal, including during the permission prompt. */
export async function openCamera(facing: 'user' | 'environment', signal: AbortSignal) {
  signal.throwIfAborted()
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('請用 HTTPS 或 localhost 開啟相機。')
  }
  // Prefer a lens supporting the full combination before locking the track.
  // This asks for permission only once and never relaxes the rear lens.
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: facing === 'environment' ? { exact: facing } : { ideal: facing },
      width: { ideal: hd.width },
      height: { ideal: hd.height },
      frameRate: { ideal: 60 },
      advanced: [
        { ...hd, frameRate: 60 },
        { ...vertical, frameRate: 60 },
        { ...hd, frameRate: 30 },
        { ...vertical, frameRate: 30 },
      ],
    },
  })
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  let closed = false
  function close() {
    if (closed) return
    closed = true
    stream.getTracks().forEach((track) => track.stop())
    video.pause()
    video.srcObject = null
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    signal.throwIfAborted()
    const track = stream.getVideoTracks()[0]
    if (!track || (facing === 'environment' && track.getSettings().facingMode === 'user'))
      throw new DOMException('找不到後鏡頭', 'NotFoundError')
    const target = await configure(track, signal)
    signal.throwIfAborted()
    video.srcObject = stream
    await video.play()
    signal.throwIfAborted()
    const settings = track.getSettings()
    const mirrored = (settings.facingMode ?? facing) === 'user'
    if (facing === 'environment' && mirrored) throw new DOMException('找不到後鏡頭', 'NotFoundError')
    return { video, track, mirrored, fps: settings.frameRate ?? target }
  } catch (error) {
    signal.removeEventListener('abort', close)
    close()
    throw error
  }
}

/** Follow decoded frames rather than the monitor's refresh rate. */
export function watchFrames(video: HTMLVideoElement, signal: AbortSignal, capture: () => void) {
  let id = 0
  let lastTime = -1
  const frameCallback = typeof video.requestVideoFrameCallback === 'function'
  function tick() {
    if (signal.aborted) return
    if (video.readyState >= 2 && (frameCallback || video.currentTime !== lastTime)) {
      lastTime = video.currentTime
      capture()
    }
    if (!signal.aborted) {
      id = frameCallback ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick)
    }
  }
  signal.addEventListener(
    'abort',
    () => {
      if (frameCallback) video.cancelVideoFrameCallback(id)
      else cancelAnimationFrame(id)
    },
    { once: true },
  )
  tick()
}
