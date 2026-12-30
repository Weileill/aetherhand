import type { Spell } from '../types'
import rules from '../../spells/default.json'

interface Trigger {
  pose: string
  motion: string
  cooldownMs: number
}

export const spells = rules satisfies Record<Spell, Trigger>

export function validateTriggers(table: Record<string, Trigger>) {
  const used = new Set<string>()
  for (const { pose, motion } of Object.values(table)) {
    const key = pose + '/' + motion
    if (used.has(key)) throw new Error('重複的招式觸發條件 ' + key)
    used.add(key)
  }
}

validateTriggers(spells)
