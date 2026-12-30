const data = {
  lift: '<path d="m5 17 7-6 7 6M5 10l7-6 7 6"/>',
  throw: '<path d="M3 14Q10-3 21 8m-6 .5L21 8l-.7-6"/><circle cx="5" cy="18.5" r="3"/>',
  ice: '<path d="m12 2 7 7-7 13L5 9Zm0 0L9 9l3 13 3-13-3-7M5 9h14"/>',
  water:
    '<path d="M12 2C10 6 5 10.4 5 14.4a7 7 0 0 0 14 0C19 10.4 14 6 12 2ZM8 14.5a4 4 0 0 0 3.5 4M19 4l1-2m.4 5L23 6"/>',
  ink: '<path d="M12 2Q5 10 5 14a7 7 0 1 0 14 0q0-4-7-12ZM9 15q.5 2 2 2"/>',
  swirl:
    '<path d="M6 15h12a3 3 0 0 1 0 6H6a3 3 0 0 1 0-6Zm2 0a3 3 0 0 1 0-6h8a3 3 0 0 1 0 6m-1-6q1-5-6-7 2 3 0 4-2 1-1 3"/>',
  more: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/></g>',
  back: '<path d="m10 5-7 7 7 7M3 12h18"/>',
  play: '<path d="m7 4 12 8-12 8Z"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  clean: '<path d="m11 19-1 1H7l-5-5L14 3l8 8-9 9h9M7 10l9 7"/>',
  shutter:
    '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="7" fill="currentColor" stroke="none"/>',

  camera:
    '<rect x="2" y="5.5" width="14" height="13" rx="3"/><path d="M16 10l5-3a.65.65 0 0 1 1 .6v8.8a.65.65 0 0 1-1 .6l-5-3"/>',
  photo:
    '<path d="M8 6 10 3h4l2 3h3a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3Z"/><circle cx="12" cy="13" r="4"/>',
  info: '<circle cx="12" cy="12" r="9.25"/><path d="M9 9.1a3 3 0 1 1 4.8 2.3c-1 .83-1.8.95-1.8 2.35M12 17h.01"/>',
  full: '<path d="M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4m0 6v4a2 2 0 0 1-2 2h-4m-6 0H5a2 2 0 0 1-2-2v-4"/>',
  flip: '<path d="M16 3l4 4-4 4M4 12c0-3 2-5 5-5h11M8 21l-4-4 4-4m12-1c0 3-2 5-5 5H4"/>',
  close: '<path d="m6 6 12 12m0-12L6 18"/>',
  undo: '<path d="M8 4 3 9l5 5M3 9h12a5 5 0 0 1 0 10H9"/>',
  reset: '<path d="M3 4v6h6m-5.5-.5A8.5 8.5 0 1 1 5 17"/>',
  draw: '<path d="M4 15 16 3a2.8 2.8 0 0 1 4 4L8 19l-5.5 1.5ZM13.5 5.5l5 5M11 21h10"/>',
  make: '<path d="m12 2 9 5v10l-9 5-9-5V7Zm0 20V12l9-5M3 7l9 5"/>',
  ruler: '<path d="M2 16 16 2l6 6L8 22Zm4-4 2.5 2.5M10 8l2.5 2.5M14 4l2.5 2.5"/>',
  snap: '<path d="M2 8V5a2 2 0 0 1 2-2h4m8 0h4a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-4m-8 0H4a2 2 0 0 1-2-2v-3"/><circle cx="12" cy="12" r="4"/>',
  save: '<path d="M12 15V3m-5 7 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  share: '<path d="M12 15V2m-5 5 5-5 5 5M7 10H4v11h16V10h-3"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  sound: '<path d="m11 4-6 5H2v6h3l6 5zM15 9c1.5 1.8 1.5 4.3 0 6m3-10c4 3.8 4 10.2 0 14"/>',
  muted: '<path d="m11 4-6 5H2v6h3l6 5zM16 9l6 6m0-6-6 6"/>',
}
export type Icon = keyof typeof data
export function icon(k: Icon) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${data[k]}</svg>`
}
