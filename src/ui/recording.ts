import type { Sound } from '../audio'
import { ClipRecorder } from '../capture'
import { el, modal, toast } from './shell'
import { icon } from './icons'

export class Recording {
  readonly recorder: ClipRecorder
  private timer = 0
  private counting = false
  private started = 0

  constructor(
    canvas: HTMLCanvasElement,
    private readonly sound: Sound,
  ) {
    el('timer').onclick = () => this.stop()
    this.recorder = new ClipRecorder(
      canvas,
      (blob) => this.show(blob),
      (message) => {
        this.stop()
        toast(message)
      },
    )
    el('rec').onclick = () => this.toggle()
  }
  get busy() {
    return this.counting || this.recorder.recording
  }

  toggle() {
    if (this.busy) {
      this.stop()
      return
    }
    if (!this.recorder.supported) {
      toast('此瀏覽器不支援錄影。')
      return
    }
    let n = 3
    this.counting = true
    const tip = el('countdown')
    const button = el('rec')
    button.innerHTML = icon('stop')
    button.setAttribute('aria-label', '停止錄影')
    button.title = '停止錄影'
    tip.hidden = false
    const count = () => {
      if (n > 0) {
        tip.textContent = String(n--)
        this.sound.play('count')
        this.timer = window.setTimeout(count, 1000)
        return
      }
      tip.hidden = true
      this.counting = false
      this.sound.play('start')
      this.recorder.start(this.sound.stream)
      this.started = performance.now()
      if (this.recorder.recording) this.tick()
    }
    count()
  }
  private tick() {
    const t = Math.floor((performance.now() - this.started) / 1000)
    if (t >= 30) {
      this.stop()
      return
    }
    const timer = el('timer')
    timer.hidden = false
    timer.textContent = '● REC  00:' + String(t).padStart(2, '0') + ' / 00:30'

    this.timer = window.setTimeout(() => this.tick(), 200)
  }
  stop() {
    clearTimeout(this.timer)
    el('countdown').hidden = el('timer').hidden = true
    if (this.recorder.recording) this.sound.play('stop')
    this.counting = false
    this.recorder.stop()
    el('rec').innerHTML = icon('record')
    el('rec').setAttribute('aria-label', '倒數錄影')
    el('rec').title = '倒數錄影'
  }
  private show(blob: Blob) {
    const filename = 'AetherHand-' + Date.now() + (blob.type.startsWith('video/mp4') ? '.mp4' : '.webm')
    const file = new File([blob], filename, { type: blob.type.split(';')[0] })
    const url = URL.createObjectURL(file)
    const share = navigator.canShare?.({ files: [file] })
    modal(
      '錄影完成',
      `<video playsinline controls src="${url}"></video>
    <div class="options">
      <a download="${filename}" class="primary" href="${url}">${icon('download')}儲存影片</a>
      ${share ? `<button class="secondary" id="share">${icon('share')}分享</button>` : ''}
    </div><p>影片只留在這個視窗，關閉前請先儲存。</p>`,
    )
    if (share)
      el('share').onclick = async () => {
        try {
          await navigator.share({ files: [file] })
        } catch (err) {
          if ((err as Error).name !== 'AbortError') el('share').textContent = '請改用儲存'
        }
      }
    el('dialog').addEventListener('close', () => URL.revokeObjectURL(url), { once: true })
  }
}
