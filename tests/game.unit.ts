import { afterEach, describe, expect, it, vi } from 'vitest'
import { actions, advance, canUseJoker, complete, consumeJoker, defaultConfig, faces, randomFace, reconcile, roll, start, togglePause, undo,
  type Face, type Game, type Round } from '../src/game'

const initial = () => start(defaultConfig)
function round(number: Round): Game {
  const game = initial()
  if (number === 1) return game
  const unpack = advance(game, 1_000)
  return number === 2 ? unpack : advance(unpack, 1_000)
}

describe('dice instructions and completion', () => {
  const expected: Record<Round, string[]> = {
    1: ['Pak een ingepakt', 'Geef een cadeautje', 'Geef de dobbelsteen', 'Iedereen schuift tegelijk één eigen cadeautje naar links', 'Pak een ingepakt', 'Pak een cadeautje van tafel en gooi'],
    2: ['Pak één eigen', 'Ruil één eigen', 'Kies iemand anders', 'Iedereen schuift tegelijk één eigen cadeautje naar rechts', 'Pak één eigen', 'Ruil één cadeautje van elk'],
    3: ['Ruil één eigen', 'Geef één eigen cadeautje aan degene met de minste', 'Iedereen schuift tegelijk alle onbeschermde cadeautjes één plaats naar links', 'Kies twee andere', 'Bescherm één eigen', 'Steel één cadeautje'],
  }

  for (const number of [1, 2, 3] as const) {
    it.each(faces)(`handles round ${number}, face %i`, (face: Face) => {
      const action = actions[number][face]
      const rolled = roll(round(number), face)
      const targets = [1, 2].slice(0, action.targets ?? 0)
      const extra = number !== 2 && face === 6
      expect(action.instruction).toContain(expected[number][face - 1])
      expect(rolled.turn.face).toBe(face)
      expect(roll(rolled, face)).toBe(rolled)
      expect(complete(rolled, targets).turn).toEqual({ face: null, player: extra ? 0 : 1, extra })
      expect(complete(rolled, [], true).turn).toEqual({ face: null, player: 1, extra: false })
    })
  }

  it('requires distinct, valid seating positions for targeted actions', () => {
    const game = roll(round(2), 6)
    for (const targets of [[], [1], [1, 1], [0, 1], [1, 6], [1, 2, 3], [1, 1.5]]) {
      expect(complete(game, targets)).toBe(game)
    }
    expect(complete(game, [2, 1]).turn.player).toBe(1)
  })

  it('rotates in seating order and wraps', () => {
    let state = initial()
    for (const player of [1, 2, 3, 4, 5, 0]) {
      state = complete(roll(state, 1), [])
      expect(state.turn.player).toBe(player)
    }
  })

  it('can chain extra rolls and ends the turn after a normal roll', () => {
    let game = round(3)
    for (let i = 0; i < 3; i++) {
      game = complete(roll(game, 6), [1])
      expect(game.turn).toEqual({ player: 0, face: null, extra: true })
    }
    expect(complete(roll(game, 1), [1]).turn).toEqual({ player: 1, face: null, extra: false })
  })

  it('allows one round transition between resolved rolls', () => {
    const one = initial()
    expect(advance(roll(one, 6), 1_000).round).toBe(1)
    const two = advance(complete(roll(one, 6), []), 5_000)
    expect(two.turn.extra).toBe(false)
    const three = advance(two, 123)
    expect(three.timer).toEqual({ deadline: 1_200_123, paused: null })
    expect(advance(three, 2_000)).toBe(three)
  })
})

describe('golden pepernoot and undo', () => {
  it('only permits the active player to repeat a live roll', () => {
    const game = round(3)
    expect(canUseJoker(game, 0, 'repeat', [])).toBe(false)
    const extra = complete(roll(game, 6), [1])
    const rolled = roll(extra, 4)
    expect(consumeJoker(rolled, 1, 'repeat', [])).toBe(rolled)
    const repeated = consumeJoker(rolled, 0, 'repeat', [])
    expect(repeated.turn).toEqual({ player: 0, face: null, extra: true })
    expect(repeated.jokers[0]).toBe(false)
    expect(undo(repeated)).toBe(repeated)
    const next = roll(repeated, 1)
    expect(consumeJoker(next, 0, 'repeat', [])).toBe(next)
  })

  it('blocks theft for the affected player and forfeits the extra roll', () => {
    const rolled = roll(round(3), 6)
    for (const [player, targets] of [[0, [1]], [1, []], [2, [1]]] as const) {
      expect(consumeJoker(rolled, player, 'block', [...targets])).toBe(rolled)
    }
    const blocked = consumeJoker(rolled, 1, 'block', [1])
    expect(blocked.turn).toEqual({ player: 1, face: null, extra: false })
    expect(blocked.jokers).toEqual([true, false, true, true, true, true])
    expect(undo(blocked)).toBe(blocked)
  })

  it('only allows participants to block a completed exchange selection', () => {
    for (const number of [2, 3] as const) {
      const face = number === 2 ? 2 : 1
      const exchange = roll(round(number), face)
      expect(canUseJoker(exchange, 0, 'block', [2])).toBe(true)
      expect(canUseJoker(exchange, 2, 'block', [2])).toBe(true)
      expect(canUseJoker(exchange, 1, 'block', [2])).toBe(false)
      expect(canUseJoker(exchange, 0, 'block', [])).toBe(false)
    }
    const twoOthers = roll(round(2), 6)
    expect(canUseJoker(twoOthers, 0, 'block', [1, 2])).toBe(false)
    expect(canUseJoker(twoOthers, 2, 'block', [1, 2])).toBe(true)
    expect(canUseJoker(roll(round(3), 2), 1, 'block', [1])).toBe(false)
  })

  it('consumes permanent protection without completing the instruction', () => {
    const rolled = roll(round(2), 1)
    const protectedGame = consumeJoker(rolled, 4, 'protect', [])
    expect(protectedGame.turn).toBe(rolled.turn)
    expect(protectedGame.jokers[4]).toBe(false)
    expect(consumeJoker(protectedGame, 4, 'protect', [])).toBe(protectedGame)
    expect(consumeJoker(rolled, -1, 'protect', [])).toBe(rolled)
  })

  it('undoes one resolved instruction before the next roll, preserving jokers and timer', () => {
    const original = consumeJoker(round(3), 2, 'protect', [])
    const rolled = roll(original, 6)
    const completed = complete(rolled, [1])
    const result = undo(completed)
    expect(result.turn).toEqual(rolled.turn)
    expect(result.timer).toBe(original.timer)
    expect(result.jokers).toBe(original.jokers)
    expect(undo(result)).toBe(result)
    const nextRolled = roll(completed, 2)
    expect(undo(nextRolled)).toBe(nextRolled)
    expect(advance(complete(roll(initial(), 3), []), 0).undo).toBeNull()
  })
})

describe('hidden timer', () => {
  it('pauses using the remaining duration and resumes with a new deadline', () => {
    const game = round(3)
    const paused = togglePause(game, 21_000)
    expect(paused.timer).toEqual({ deadline: null, paused: 1_180_000 })
    expect(reconcile(paused, 9_000_000)).toBe(paused)
    expect(roll(paused, 6)).toBe(paused)
    expect(consumeJoker(paused, 0, 'protect', [])).toBe(paused)
    const resumed = togglePause(paused, 9_000_000)
    expect(resumed.timer).toEqual({ deadline: 10_180_000, paused: null })
    expect(reconcile(resumed, 10_179_999)).toBe(resumed)
    expect(reconcile(resumed, 10_180_000).ended).toBe(true)
  })

  it('finishes a pending instruction on expiry and cannot pause after the deadline', () => {
    const game = roll(round(3), 1)
    const end = togglePause(game, 1_201_001)
    expect(end.ended).toBe(true)
    expect(end.turn.face).toBeNull()
    expect(roll(end, 1)).toBe(end)
    expect(undo(end)).toBe(end)
  })
})

afterEach(() => vi.restoreAllMocks())

it('rejects the unequal range of random bytes before mapping to six faces', () => {
  const delegate = crypto.getRandomValues.bind(crypto)
  const mock = vi.spyOn(crypto, 'getRandomValues').mockImplementationOnce(view => {
    if (view instanceof Uint8Array) view[0] = 255
    return view
  }).mockImplementationOnce(view => {
    if (view instanceof Uint8Array) view[0] = 251
    return view
  }).mockImplementation(delegate)
  expect(randomFace()).toBe(6)
  expect(mock).toHaveBeenCalledTimes(2)
})
