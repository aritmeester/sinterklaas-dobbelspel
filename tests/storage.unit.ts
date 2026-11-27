import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { advance, complete, consumeJoker, defaultConfig, defaultPreferences, roll, start, togglePause } from '../src/game'
import { load, save, storageKey } from '../src/storage'

let values: Map<string, string>
beforeEach(() => {
  values = new Map()
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value) })
})
afterEach(() => vi.unstubAllGlobals())

it('round-trips player order, timer, jokers, preferences, undo and a pending extra roll', () => {
  const config = { ...defaultConfig, players: ['Sofie', 'Joost', 'Nina'] }
  const preferences = { ...defaultPreferences, wake: false, dice: 'physical' as const }
  const finale = advance(advance(start(config), 0), 1_000)
  const game = complete(roll(consumeJoker(finale, 1, 'protect', []), 6), [2])
  const saved = { config, preferences, game }
  expect(save(saved)).toBe(true)
  expect(load(1_001)).toEqual(saved)
  expect(load(1_301_000).game?.ended).toBe(true)
})

it('restores a paused timer after a long suspension', () => {
  const finale = advance(advance(start(defaultConfig), 0), 1_000)
  const game = togglePause(roll(finale, 2), 2_000)
  save({ config: defaultConfig, preferences: defaultPreferences, game })
  expect(load(8_000_000).game).toEqual(game)
})

it('recovers defaults from malformed or future versions', () => {
  values.set(storageKey, '{')
  expect(load().game).toBeNull()
  values.set(storageKey, JSON.stringify({ version: 22, game: start(defaultConfig) }))
  expect(load()).toEqual({ config: defaultConfig, preferences: defaultPreferences, game: null })
})

it('rejects invalid nested state while keeping valid preferences and configuration', () => {
  const game = start(defaultConfig)
  const invalid = [
    { ...game, turn: { player: 6, face: 7, extra: false } },
    { ...game, jokers: [true] },
    { ...game, round: 3 },
    { ...game, round: 3, timer: { deadline: null, paused: -1 } },
    { ...game, undo: { turn: { player: 0, face: null, extra: false }, moved: true } },
    { ...game, config: { ...game.config, players: ['Ada', 'ADA'] } },
  ]
  for (const value of invalid) {
    const preferences = { ...defaultPreferences, speech: true }
    values.set(storageKey, JSON.stringify({ version: 1, config: defaultConfig, preferences, game: value }))
    expect(load()).toEqual({ config: defaultConfig, preferences, game: null })
  }
})

it('handles unavailable storage without crashing', () => {
  const fail = () => { throw new Error('Denied') }
  vi.stubGlobal('localStorage', { getItem: fail, setItem: fail })
  expect(load().game).toBeNull()
  expect(save({ config: defaultConfig, preferences: defaultPreferences, game: null })).toBe(false)
})
