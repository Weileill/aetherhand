import type { Point } from '../types'
import type { PalmState } from '../gesture/palm'
import { icon, type Icon } from './icons'
import { objects, type Command } from './shell'

/** Eight fixed places: the hand learns directions, not names. */
export const wheel: [Command | 'more', string, Icon][] = [
  ['ice', objects.ice, 'ice'],
  ['water', objects.water, 'water'],
  ['ink', objects.ink, 'ink'],
  ['swirl', objects.swirl, 'swirl'],
  ['more', '更多工具', 'more'],
  ['draw', '空中畫筆', 'draw'],
  ['make', '手繪造物', 'make'],
  ['custom', objects.custom, 'throw'],
]
const names = wheel.map(([, name]) => name)

/** Wheel around the palm. The hand steers it like a joystick, so that it
 * never has to cover the item it chooses. Also works by touch. */
export class Ring {
  private readonly buttons: HTMLButtonElement[]
  private readonly label: HTMLElement
  private active: number | null = null
  private radius = 120
  constructor(
    private readonly root: HTMLElement,
    choose: (slot: number) => void,
    dismiss: () => void,
  ) {
    root.innerHTML =
      '<div class="wheel"><svg class="charge" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" pathLength="1"/></svg>' +
      wheel
        .map(
          ([key, name, ic], i) =>
            `<button data-ring="${key}" style="--a:${i * 45}deg" aria-label="${name}">${icon(ic)}</button>`,
        )
        .join('') +
      '<i></i><span></span></div>'
    this.buttons = Array.from(root.querySelectorAll('button'))
    this.label = root.querySelector('span')!
    this.buttons.forEach((b, i) => {
      b.onclick = () => choose(i)
      b.onpointerenter = b.onfocus = () => this.highlight(i)
    })
    root.onclick = (e) => {
      if (e.target === root) dismiss()
    }
  }
  get open() {
    return !this.root.hidden && this.root.classList.contains('open')
  }
  private place(p: Point) {
    const w = innerWidth,
      h = innerHeight
    this.radius = Math.max(88, Math.min(142, Math.min(w, h) * 0.29))
    const margin = this.radius + 36
    const x = Math.max(margin, Math.min(w - margin, p.x)),
      y = Math.max(margin, Math.min(h - margin, p.y))
    this.root.style.setProperty('--x', x + 'px')
    this.root.style.setProperty('--y', y + 'px')
    this.root.style.setProperty('--r', this.radius + 'px')
  }
  private highlight(slot: number | null) {
    this.active = slot
    this.buttons.forEach((b, i) => b.classList.toggle('active', i === slot))
    this.label.textContent = slot === null ? '' : names[slot]
  }
  charge(p: Point, progress: number) {
    if (progress <= 0) return
    this.place(p)
    this.root.hidden = false
    this.root.classList.remove('open')
    this.root.style.setProperty('--p', String(progress))
  }
  /** `unavailable` slots stay in place but are dimmed. */
  show(p: Point, unavailable: (key: string) => boolean, hint: string) {
    this.place(p)
    this.highlight(null)
    this.label.textContent = hint
    this.buttons.forEach((b) => b.classList.toggle('empty', unavailable(b.dataset.ring!)))
    this.root.style.setProperty('--kx', '0px')
    this.root.style.setProperty('--ky', '0px')
    this.root.hidden = false
    this.root.classList.add('open')
  }
  steer({ offset, slot }: PalmState) {
    // The knob reaches the items when the hand has moved one palm length.
    const k = Math.min(1, 0.72 / Math.max(0.01, Math.hypot(offset.x, offset.y))) * this.radius
    this.root.style.setProperty('--kx', offset.x * k + 'px')
    this.root.style.setProperty('--ky', offset.y * k + 'px')
    if (slot !== this.active) this.highlight(slot)
  }
  focus() {
    this.buttons[0].focus({ preventScroll: true })
  }
  turn(delta: number) {
    const at = this.buttons.indexOf(document.activeElement as HTMLButtonElement)
    this.buttons[(at + delta + this.buttons.length) % this.buttons.length].focus({ preventScroll: true })
  }
  close() {
    this.root.hidden = true
    this.root.classList.remove('open')
    this.active = null
  }
}
