/** The caller owns the abort signal, including during the permission prompt. */
export async function openCamera(facing: 'user' | 'environment', signal: AbortSignal) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('請透過 HTTPS 或 localhost 在系統瀏覽器開啟相機。')
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: facing === 'environment' ? { exact: facing } : { ideal: facing },
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30, max: 30 },
    },
  })
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  function close() {
    stream.getTracks().forEach((track) => track.stop())
    video.pause()
    video.srcObject = null
  }
  // Permission may arrive after the user dismissed the camera screen.
  if (signal.aborted) {
    close()
    throw signal.reason
  }
  signal.addEventListener('abort', close, { once: true })
  const track = stream.getVideoTracks()[0]
  if (facing === 'environment' && track.getSettings().facingMode === 'user') {
    close()
    throw new DOMException('裝置回傳了前鏡頭', 'NotFoundError')
  }
  video.srcObject = stream
  await video.play()
  signal.throwIfAborted()
  const mirrored = (track.getSettings().facingMode ?? facing) === 'user'
  return { video, track, mirrored }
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
