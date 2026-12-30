// Prefer a shareable H.264 clip. Firefox and some Chromium builds offer only
// WebM. Leave the final choice to the browser if neither explicit pair works.
function format(audio: boolean) {
  const candidates = audio
    ? ['video/mp4;codecs=avc1.42E034,mp4a.40.2', 'video/webm;codecs=vp8,opus', 'video/mp4']
    : ['video/mp4;codecs=avc1.42E034', 'video/webm;codecs=vp8', 'video/mp4']
  return candidates.find((type) => MediaRecorder.isTypeSupported?.(type))
}

export class ClipRecorder {
  private recorder?: MediaRecorder

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onClip: (blob: Blob) => void,
    private readonly onError: (message: string) => void,
  ) {}

  get supported() {
    return typeof MediaRecorder === 'function' && typeof this.canvas.captureStream === 'function'
  }

  get recording() {
    return this.recorder?.state === 'recording'
  }

  start(audio?: MediaStream) {
    if (this.recorder) return
    if (!this.supported) return this.onError('此瀏覽器不支援畫面錄製。')
    let stream: MediaStream | undefined
    try {
      stream = this.canvas.captureStream(30)
      const soundtrack = audio?.getAudioTracks().find((track) => track.readyState === 'live')
      // Only session-owned tracks are stopped. The mixer survives repeated clips.
      if (soundtrack) stream.addTrack(soundtrack.clone())
      const pixels = this.canvas.width * this.canvas.height
      const recorder = new MediaRecorder(stream, {
        mimeType: format(!!soundtrack),
        videoBitsPerSecond: Math.min(12_000_000, Math.max(3_000_000, pixels * 5)),
      })
      this.recorder = recorder
      const chunks: Blob[] = []
      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data)
      }
      recorder.onerror = () => {
        this.release(recorder)
        this.onError('影片編碼中斷，請重新錄製。')
      }
      // stop() queues one last dataavailable before stop. Keep the tracks
      // alive until that final chunk has arrived.
      recorder.onstop = () => {
        this.release(recorder)
        if (!chunks.length) return this.onError('未錄到畫面，請稍候再試。')
        const type = chunks[0].type || recorder.mimeType
        this.onClip(new Blob(chunks, { type }))
      }
      recorder.start(1000)
    } catch {
      if (this.recorder) this.release(this.recorder)
      else stream?.getTracks().forEach((track) => track.stop())
      this.onError('無法開始錄製，請確認瀏覽器支援影片編碼。')
    }
  }

  stop() {
    const recorder = this.recorder
    if (!recorder || recorder.state === 'inactive') return
    try {
      recorder.stop()
    } catch {
      this.release(recorder)
      this.onError('錄製中斷，請再試一次。')
    }
  }

  private release(recorder: MediaRecorder) {
    recorder.onstop = recorder.onerror = recorder.ondataavailable = null
    recorder.stream.getTracks().forEach((track) => track.stop())
    this.recorder = undefined
  }
}
