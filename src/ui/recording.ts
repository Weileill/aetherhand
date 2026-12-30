import { icon } from './icons'
import { $, modal, tip } from './shell'
import type { Studio } from '../render/studio'

// The recorder owns only an off-screen canvas track. Neither microphone
// nor menu, cursor or other HTML controls ever enter the recorded stream.
export class Clip {
  private ctx = document.createElement('canvas').getContext('2d', { alpha: false })!
  private recorder?: MediaRecorder
  private started = 0
  private last = -Infinity
  private timer?: number
  get busy() {
    return !!this.recorder
  }
  constructor(
    private stage: Studio,
    private ink: HTMLCanvasElement,
  ) {
    $('record').onclick = () => this.stop()
  }
  get supported() {
    return typeof MediaRecorder === 'function' && typeof this.ctx.canvas.captureStream === 'function'
  }
  start() {
    if (this.busy || !this.supported) return
    const canvas = this.ctx.canvas
    const { width, height } = this.stage.view
    const scale = Math.min(1280 / Math.max(width, height), devicePixelRatio)
    canvas.width = Math.round(width * scale * 0.5) * 2
    canvas.height = Math.round(height * scale * 0.5) * 2
    let stream: MediaStream | undefined
    try {
      stream = canvas.captureStream(24)
      const mimeType = ['video/mp4;codecs=avc1.42E034', 'video/webm;codecs=vp8', 'video/mp4'].find((t) =>
        MediaRecorder.isTypeSupported?.(t),
      )
      const recorder = (this.recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5200000 }))
      const parts: Blob[] = []
      recorder.ondataavailable = ({ data }) => {
        if (data.size) parts.push(data)
      }
      recorder.onerror = () => {
        this.release()
        tip('影片編碼失敗，請試用畫面截圖')
      }
      recorder.onstop = () => {
        this.release()
        if (!parts.length) {
          tip('未錄到畫面，請稍候再試')
          return
        }
        const blob = new Blob(parts, { type: parts[0].type || recorder.mimeType })
        this.show(blob)
      }
      this.started = performance.now()
      this.last = -Infinity
      recorder.start()
      $('record').hidden = false
      $('app').classList.add('recording')
      this.timer = window.setTimeout(() => this.stop(), 10000)
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      this.release()
      tip('無法開始錄製，請改用畫面截圖')
    }
  }
  frame(now: number) {
    if (this.recorder?.state !== 'recording') return
    const remaining = Math.max(0, Math.ceil((this.started + 10000 - now) / 1000))
    const label = '停止錄影 ' + Math.min(10, remaining)
    if ($('record').textContent !== label) $('record').textContent = label
    if (now - this.last < 1000 / 24 - 1) return
    this.stage.composite(this.ctx, this.ink)
    this.last = now
  }
  stop() {
    if (this.recorder?.state === 'recording') this.recorder.stop()
  }
  discard() {
    this.stop()
    this.release()
  }
  private release() {
    clearTimeout(this.timer)
    const r = this.recorder
    if (r) {
      r.onstop = r.ondataavailable = r.onerror = null
      r.stream.getTracks().forEach((t) => t.stop())
    }
    this.recorder = undefined
    $('record').hidden = true
    $('app').classList.remove('recording')
  }
  private show(blob: Blob) {
    const url = URL.createObjectURL(blob)
    const name = 'AetherHand-' + Date.now() + (blob.type.includes('mp4') ? '.mp4' : '.webm')
    const file = new File([blob], name, { type: blob.type.split(';')[0] })
    const share = navigator.canShare?.({ files: [file] })
    modal(
      '短片回放',
      `<video id="replay" src="${url}" playsinline muted autoplay loop controls></video>
    <div class="row"><a class="solid" id="save" download="${name}" href="${url}">${icon('save')}儲存短片</a>
    ${share ? '<button id="share" class="solid">分享</button>' : ''}</div>`,
    )
    if (share)
      $('share').onclick = async () => {
        try {
          await navigator.share({ files: [file] })
        } catch (e) {
          if ((e as Error).name !== 'AbortError') tip('請改用儲存短片')
        }
      }
    $('dialog').addEventListener('close', () => URL.revokeObjectURL(url), { once: true })
  }
}
