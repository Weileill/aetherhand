/** Measurements of this device from an earlier visit. Storage can be blocked. */
export function recall(name: string) {
  try {
    return localStorage.getItem('aetherhand:' + name)
  } catch {
    return null
  }
}
export function remember(name: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem('aetherhand:' + name)
    else localStorage.setItem('aetherhand:' + name, value)
  } catch {
    // The measurement is simply repeated next time.
  }
}
