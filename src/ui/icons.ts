const data = {
  camera:
    '<rect x="2" y="5.5" width="14" height="13" rx="3"/><path d="M16 10l5-3a.65.65 0 0 1 1 .6v8.8a.65.65 0 0 1-1 .6l-5-3"/>',
  photo:
    '<path d="M8 6 10 3h4l2 3h3a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3Z"/><circle cx="12" cy="13" r="4"/>',
  info: '<circle cx="12" cy="12" r="9.25"/><path d="M9 9.1a3 3 0 1 1 4.8 2.3c-1 .83-1.8.95-1.8 2.35M12 17h.01"/>',
  full: '<path d="M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4m0 6v4a2 2 0 0 1-2 2h-4m-6 0H5a2 2 0 0 1-2-2v-4"/>',
  flip: '<path d="M16 3l4 4-4 4M4 12c0-3 2-5 5-5h11M8 21l-4-4 4-4m12-1c0 3-2 5-5 5H4"/>',
  menu: '<g fill="currentColor" stroke="none"><rect x="2" y="2" rx="2.3" width="8.5" height="8.5"/><rect x="13.5" y="2" rx="2.3" width="8.5" height="8.5"/><rect x="2" y="13.5" rx="2.3" width="8.5" height="8.5"/><rect x="13.5" y="13.5" rx="2.3" width="8.5" height="8.5"/></g>',
  up: '<path d="m5 11 7-7 7 7m-7-7v16"/>',
  close: '<path d="m6 6 12 12m0-12L6 18"/>',
  undo: '<path d="M8 4 3 9l5 5M3 9h12a5 5 0 0 1 0 10H9"/>',
  reset: '<path d="M3 4v6h6m-5.5-.5A8.5 8.5 0 1 1 5 17"/>',
  throw:
    '<circle cx="12" cy="12" r="9.2"/><path d="M5.5 5.5a6.8 6.8 0 0 1 0 13m13-13a6.8 6.8 0 0 0 0 13M3 12h18M12 3v18" transform="rotate(-27 12 12)"/>',
  draw: '<path d="M4 15 16 3a2.8 2.8 0 0 1 4 4L8 19l-5.5 1.5ZM13.5 5.5l5 5M11 21h10"/>',
  make: '<path d="m12 2 9 5v10l-9 5-9-5V7Zm0 20V12l9-5M3 7l9 5"/>',
  ruler: '<path d="M2 16 16 2l6 6L8 22Zm4-4 2.5 2.5M10 8l2.5 2.5M14 4l2.5 2.5"/>',
  snap: '<path d="M2 8V5a2 2 0 0 1 2-2h4m8 0h4a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-4m-8 0H4a2 2 0 0 1-2-2v-3"/><circle cx="12" cy="12" r="4"/>',
  save: '<path d="M12 15V3m-5 7 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  share: '<path d="M12 15V2m-5 5 5-5 5 5M7 10H4v11h16V10h-3"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  score: '<path d="M6 4h12v6a6 6 0 1 1-12 0ZM12 16v4m-4 1h8M6 6H2c0 4 1.5 6 5 6m11-6h4c0 4-1.5 6-5 6"/>',
  hand: '<path d="m5 14 3 3V4a2 2 0 0 1 4 0v7a2 2 0 0 1 4 0 2 2 0 0 1 3 1c1.8-.4 3 .7 3 2v2a6 6 0 0 1-6 6h-4a5 5 0 0 1-4-2l-5-5a1.6 1.6 0 0 1 2-1Z"/>',
  sound: '<path d="m11 4-6 5H2v6h3l6 5zM15 9c1.5 1.8 1.5 4.3 0 6m3-10c4 3.8 4 10.2 0 14"/>',
  muted: '<path d="m11 4-6 5H2v6h3l6 5zM16 9l6 6m0-6-6 6"/>',
}
export type Icon = keyof typeof data
export function icon(k: Icon) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${data[k]}</svg>`
}
