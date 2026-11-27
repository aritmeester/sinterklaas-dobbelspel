import { defaultConfig, defaultPreferences, faces, reconcile, type Config, type Game, type Preferences, type Turn } from './game'

export const storageKey = 'sinterklaas-dobbelspel'
const version = 1
export type Saved = { config: Config; preferences: Preferences; game: Game | null }
type RecordValue = Record<string, unknown>
const record = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null && !Array.isArray(value)
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max

export function isConfig(value: unknown): value is Config {
  return record(value) && Array.isArray(value.players) && integer(value.players.length, 2, 12)
    && value.players.every(name => typeof name === 'string' && name.trim().length > 0 && name.length <= 32)
    && new Set(value.players.map((name: string) => name.trim().toLocaleLowerCase('nl'))).size === value.players.length
    && integer(value.presents, 1, 10) && integer(value.maximum, value.presents, 20) && integer(value.minutes, 1, 90)
}
function isPreferences(value: unknown): value is Preferences {
  return record(value) && typeof value.sound === 'boolean' && typeof value.speech === 'boolean' && typeof value.wake === 'boolean'
    && (value.dice === 'digital' || value.dice === 'physical')
}
function isTurn(value: unknown, size: number): value is Turn {
  return record(value) && integer(value.player, 0, size - 1) && typeof value.extra === 'boolean'
    && (value.face === null || faces.some(face => value.face === face))
}
function isGame(value: unknown): value is Game {
  if (!record(value) || !isConfig(value.config) || !integer(value.round, 1, 3) || typeof value.ended !== 'boolean') return false
  const size = value.config.players.length
  if (!isTurn(value.turn, size) || !Array.isArray(value.jokers) || value.jokers.length !== size
    || !value.jokers.every(joker => typeof joker === 'boolean')) return false
  const timer = value.timer
  if (value.round === 3) {
    if (!record(timer) || !((timer.paused === null && integer(timer.deadline, 1, Number.MAX_SAFE_INTEGER))
      || (timer.deadline === null && integer(timer.paused, 1, value.config.minutes * 60_000)))) return false
  } else if (timer !== null || value.ended) return false
  if (value.ended && (value.turn.face !== null || value.turn.extra || value.undo !== null)) return false
  const undo = value.undo
  return undo === null || (record(undo) && isTurn(undo.turn, size) && undo.turn.face !== null && typeof undo.moved === 'boolean')
}

export function load(now = Date.now()): Saved {
  const fallback = { config: defaultConfig, preferences: defaultPreferences, game: null }
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (!record(value) || value.version !== version) return fallback
    const game = isGame(value.game) ? reconcile(value.game, now) : null
    return {
      config: isConfig(value.config) ? value.config : game?.config ?? defaultConfig,
      preferences: isPreferences(value.preferences) ? value.preferences : defaultPreferences,
      game,
    }
  } catch {
    return fallback
  }
}

export function save(value: Saved): boolean {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ version, ...value }))
    return true
  } catch {
    return false
  }
}
