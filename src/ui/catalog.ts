import type { Spell } from '../types'

export const catalog = [
  {
    id: 'lightning',
    title: '指間雷電',
    en: 'Arc Lightning',
    color: '#72e6ff',
    action: '握緊拳頭，再迅速張開五指。',
    detail: '先握拳停一下，再一口氣張開手。保持張掌，讓指尖靠近或拉開，改變電弧的密度。',
    demo: '拖曳手套移動電弧，點一下讓雷光爆發。',
    art: '<path d="M37 4 12 35l15-3-6 25 29-35-17 4Z" fill="currentColor" stroke="none"/><path d="m30 10-19 15 7-1M30 53l21-17-8 2M25 15l-9 3-5 9m27 20 10-3 5-11"/>',
  },
  {
    id: 'cut',
    title: '空間切割',
    en: 'Rift Slash',
    color: '#c1a3ff',
    action: '五指伸直併攏，沿掌緣方向快速揮切。',
    detail: '拇指貼緊手掌，像用手刀一樣側向揮過鏡頭。換個方向再切，最多能同時留下三道裂縫。',
    demo: '在天空任意劃一刀，連續切開三層空間。',
    art: '<path d="M7 50Q24 32 54 8L36 31l5-1L8 54l17-20Z" fill="currentColor" stroke="none"/><path d="m7 37 10-6-5-1 30-18m10 11L40 36l7-2-23 14M31 9l-10 4m12 39 9-3" />',
  },
  {
    id: 'shield',
    title: '六角護盾',
    en: 'Hex Aegis',
    color: '#65f4dc',
    action: '掌心朝向鏡頭，五指張開並停住。',
    detail: '讓掌心正對鏡頭，手指自然分開，維持約 0.3 秒。緩慢移動手掌帶動護盾，點擊護盾可看見衝擊波。',
    demo: '點擊護盾的任一處，觀察能量漣漪。',
    art: '<path d="M30 5 51 14l-3 22-7 9-11 9-11-9-7-9-3-22Z"/><path d="m30 11 15 7-2 15-4 7-9 8-9-8-4-7-2-15Z"/><path d="m30 19 8 5v9l-8 5-8-5v-9Zm0 0v-8m-8 22-5 2m21-2 5 2"/><path d="m30 23 4 6-4 5-4-5Z" fill="currentColor"/>',
  },
  {
    id: 'orb',
    title: '元素球',
    en: 'Elemental Core',
    color: '#ffb263',
    action: '五指半彎蓄力，握拳引爆或向前推出。',
    detail: '像抓住一顆看不見的球，保持爪形直到光球成形。握緊讓它內爆，或張掌往鏡頭推。用系統降臨切換元素。',
    demo: '拖曳移動光球，放開引爆。選擇系統降臨可切換元素。',
    art: '<path d="M31 6c7 12-3 12 6 19 4-3 6-5 5-10 16 18 8 33-9 36 9-8 4-14-1-19 0 6-9 8-6 18C7 40 13 28 22 19c-1 6 1 8 3 8 5-8 1-14 6-21Z" fill="currentColor" stroke="none"/><path d="M14 24a19 19 0 0 0 12 28M46 43a19 19 0 0 0 1-24M11 32C-2 51 26 41 40 35c15-7 22-18 9-16"/>',
  },
  {
    id: 'sigil',
    title: '畫陣詠唱',
    en: 'Astral Sigil',
    color: '#ffe59f',
    action: '伸出食指畫圓，疊加符文後推掌釋放。',
    detail:
      '用食指在空中畫一個完整的圓。圓內可再畫三角形、閃電或五芒星，畫完稍停，最多三層。最後張掌向前推。',
    demo: '點一下釋放法陣，再點一下重新詠唱。',
    art: '<circle cx="30" cy="30" r="22"/><circle cx="30" cy="30" r="17"/><path d="m30 7 6 16 16 7-16 7-6 16-6-16-16-7 16-7Z"/><path d="M16 16l14 4 14-4-4 14 4 14-14-4-14 4 4-14Z"/><path d="m30 23 4 7-4 7-4-7Z" fill="currentColor"/>',
  },
  {
    id: 'menu',
    title: '系統降臨',
    en: 'Aether Link',
    color: '#a2caff',
    action: '食指與中指併攏，稍停後向下劃。',
    detail:
      '比出劍指停一下再往下劃。食指指向元素，拇指和食指捏合確認。也可以直接點選。張掌往旁邊揮，即可關閉。',
    demo: '點選一種元素，帶著新的顏色試放元素球。',
    art: '<path d="m30 6 23 12-23 12L7 18Z"/><path d="m11 26-4 2 23 12 23-12-4-2M11 36l-4 2 23 13 23-13-4-2"/><path d="m30 13 10 5-10 5-10-5Z" fill="currentColor"/>',
  },
] satisfies {
  id: Spell
  title: string
  en: string
  action: string
  detail: string
  demo: string
  color: string
  art: string
}[]

export type Skill = (typeof catalog)[number]
export function emblem(skill: Skill) {
  return `<svg aria-hidden="true" viewBox="0 0 60 60" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round">${skill.art}</svg>`
}
export const elements = [
  { label: '炎', color: '#ff8338', rgb: [1, 0.46, 0.14], skill: 3 },
  { label: '冰', color: '#68dbff', rgb: [0.2, 0.77, 1], skill: 2 },
  { label: '雷', color: '#c29bff', rgb: [0.64, 0.32, 1], skill: 0 },
  { label: '風', color: '#62ffbc', rgb: [0.15, 1, 0.61], skill: 1 },
  { label: '光', color: '#ffec9c', rgb: [1, 0.88, 0.42], skill: 4 },
]
