import { el } from './shell'
import { elements } from './catalog'
import type { Point } from '../types'

export class Wheel {
  private buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-element]'))
  private hover = -1
  private hitTime = 0
  private panel = el('wheel')
  private cursor = el('cursor')
  private glass = this.panel.querySelector<HTMLElement>('.air')!
  private tilt(point?: Point) {
    if (document.body.classList.contains('soft')) return
    const rect = this.panel.getBoundingClientRect()
    const dx = point ? Math.max(-0.6, Math.min(0.6, (point.x - rect.x) / rect.width - 0.5)) : 0
    const dy = point ? Math.max(-0.6, Math.min(0.6, (point.y - rect.y) / rect.height - 0.5)) : 0
    this.glass.style.transform = 'rotateX(' + -dy * 10 + 'deg) rotateY(' + dx * 12 + 'deg)'
  }
  constructor(
    private select: (i: number) => void,
    dismiss: () => void,
  ) {
    this.buttons.forEach((button, i) => (button.onclick = () => select(i)))
    el('close-air').onclick = dismiss
    this.panel.onpointermove = (e) => this.tilt({ x: e.clientX, y: e.clientY })
    this.panel.onpointerleave = () => this.tilt()
  }
  get open() {
    return !this.panel.hidden
  }
  show(live: boolean) {
    this.panel.hidden = false
    el('air-tip').textContent = live ? '食指指向元素，捏合確認或直接點選' : '選擇元素，試放不同的元素球'
    el('close-air').hidden = !live
  }
  hide() {
    if (this.open) {
      this.glass.style.transform = ''
      this.panel.hidden = true
      this.hover = -1
      this.cursor.hidden = true
      for (const b of this.buttons) b.classList.remove('hover')
    }
  }
  track(point: Point | undefined, pinching: boolean) {
    this.cursor.hidden = !point
    this.tilt(point)
    if (!point) return
    this.cursor.style.left = point.x + 'px'
    this.cursor.style.top = point.y + 'px'
    // Pinching moves the fingertip. Latch the last aimed key briefly.
    const t = performance.now()
    if (pinching && t - this.hitTime < 400) return
    const next = this.buttons.findIndex((b) => {
      const r = b.getBoundingClientRect()
      return (
        point.x >= r.left - 3 && point.x <= r.right + 3 && point.y >= r.top - 8 && point.y <= r.bottom + 8
      )
    })
    if (next >= 0) this.hitTime = t
    else if (t - this.hitTime < 250) return
    this.hover = next
    this.buttons.forEach((button, i) => button.classList.toggle('hover', i === next))
  }
  confirm() {
    if (this.hover >= 0 && performance.now() - this.hitTime < 450) this.select(this.hover)
  }
  get label() {
    return elements[this.hover]?.label
  }
}
