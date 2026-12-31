export const formats = {
  auto: '自動',
  '1080-60': '1080p · 60 fps',
  '1080-30': '1080p · 30 fps',
  '720-60': '720p · 60 fps',
  '720-30': '720p · 30 fps',
  '480-30': '480p · 30 fps',
}
export type Format = keyof typeof formats
const hd = { width: 1280, height: 720 }

function matches(settings: MediaTrackSettings, fps: number, size = hd) {
  const { width, height, frameRate } = settings
  // Portrait devices can report the two dimensions in screen order.
  if (width && height && (Math.max(width, height) !== size.width || Math.min(width, height) !== size.height))
    return false
  return frameRate === undefined || Math.abs(frameRate - fps) < 0.1
}

/** Resolution and rate must be available together. Capability maxima alone
 * cannot tell us that, so try the actual format on the selected lens. */
async function configure(track: MediaStreamTrack, signal: AbortSignal, format: Format, reset = false) {
  const manual = format !== 'auto'
  if (reset && !manual) {
    await track.applyConstraints(preferred())
    signal.throwIfAborted()
  }
  const initial = track.getSettings()
  const portrait = (initial.height ?? 0) > (initial.width ?? 0)
  // Some phones rotate reported dimensions but take constraints in sensor order.
  // Preserve a better native format negotiated by the browser, including
  // non-16:9 sensors. Never force these cameras back down to 720p.
  if (
    !manual &&
    Math.max(initial.width ?? 0, initial.height ?? 0) >= 1280 &&
    Math.min(initial.width ?? 0, initial.height ?? 0) > 720 &&
    (initial.frameRate ?? 30) >= 29
  )
    return initial.frameRate ?? 30
  const fullHd = { width: 1920, height: 1080 }
  const size = format.startsWith('1080')
    ? fullHd
    : format.startsWith('480')
      ? { width: 640, height: 480 }
      : hd
  // Some Android drivers start in VGA even with ideal constraints. Verify
  // actual frame rate and size together before accepting a lower resolution.
  const caps = !manual ? track.getCapabilities?.() : undefined
  const maxW = caps?.width?.max ?? 0,
    maxH = caps?.height?.max ?? 0
  const probeFullHd =
    !manual &&
    (Math.min(initial.width ?? 0, initial.height ?? 0) < 720 ||
      (Math.max(maxW, maxH) >= 1920 && Math.min(maxW, maxH) >= 1080))
  for (const candidate of probeFullHd ? [fullHd, hd] : [size]) {
    const sizes = portrait ? [{ width: candidate.height, height: candidate.width }, candidate] : [candidate]
    for (const fps of manual ? [format.endsWith('60') ? 60 : 30] : [60, 30]) {
      for (const { width, height } of sizes) {
        signal.throwIfAborted()
        try {
          await track.applyConstraints({
            width: { exact: width },
            height: { exact: height },
            frameRate: { exact: fps },
          })
          if (matches(track.getSettings(), fps, candidate)) return fps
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
  }
  if (manual) throw new DOMException('此鏡頭不支援這組設定', 'OverconstrainedError')
  // A legacy camera may only offer e.g. 640x480 at 25 Hz.
  signal.throwIfAborted()
  await track.applyConstraints({
    width: { ideal: portrait ? hd.height : hd.width },
    height: { ideal: portrait ? hd.width : hd.height },
    frameRate: { ideal: 30, max: 30 },
  })
  return 30
}

function preferred(): MediaTrackConstraints {
  return { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } }
}

/** Try a format on the same lens. Some implementations silently substitute
 * a smaller mode, so also restore on a mismatched settings report. */
export async function switchFormat(track: MediaStreamTrack, signal: AbortSignal, format: Format) {
  signal.throwIfAborted()
  const previous = track.getConstraints()
  try {
    const fps = await configure(track, signal, format, true)
    return track.getSettings().frameRate ?? fps
  } catch (error) {
    if (!signal.aborted) await track.applyConstraints(previous)
    throw error
  }
}

/** The caller owns the abort signal, including during the permission prompt. */
export async function openCamera(
  facing: 'user' | 'environment',
  signal: AbortSignal,
  format: Format = 'auto',
) {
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
      ...preferred(),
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
    let applied = format
    let target: number
    try {
      target = await configure(track, signal, format)
    } catch (e) {
      if (format === 'auto' || !(e instanceof Error && e.name === 'OverconstrainedError')) throw e
      applied = 'auto'
      target = await configure(track, signal, 'auto', true)
    }
    signal.throwIfAborted()
    video.srcObject = stream
    await video.play()
    signal.throwIfAborted()
    const settings = track.getSettings()
    const mirrored = (settings.facingMode ?? facing) === 'user'
    if (facing === 'environment' && mirrored) throw new DOMException('找不到後鏡頭', 'NotFoundError')
    return { video, track, mirrored, fps: settings.frameRate ?? target, applied }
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
