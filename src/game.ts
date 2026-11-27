export const faces = [1, 2, 3, 4, 5, 6] as const
export type Face = typeof faces[number]
export type Round = 1 | 2 | 3
export type Preferences = { sound: boolean; speech: boolean; wake: boolean; dice: 'digital' | 'physical' }
export type Config = { players: string[]; presents: number; minutes: number; maximum: number }
export type Turn = { player: number; face: Face | null; extra: boolean }
export type Timer = { deadline: number; paused: null } | { deadline: null; paused: number }
export type Game = {
  config: Config
  round: Round
  turn: Turn
  jokers: boolean[]
  timer: Timer | null
  ended: boolean
  undo: { turn: Turn; moved: boolean } | null
}
export type Action = { title: string; instruction: string; targets?: 1 | 2; block?: boolean; extra?: boolean }

export const defaultConfig: Config = {
  players: Array.from({ length: 6 }, (_, index) => `Speler ${index + 1}`),
  presents: 3,
  minutes: 20,
  maximum: 5,
}
export const defaultPreferences: Preferences = { sound: true, speech: false, wake: true, dice: 'digital' }
export const rounds = {
  1: { name: 'Cadeautjes verzamelen', short: 'Verzamelen', intro: 'Leg alle ingepakte cadeautjes midden op tafel.' },
  2: { name: 'Uitpakken en ruilen', short: 'Uitpakken', intro: 'Pak cadeautjes pas uit wanneer de dobbelsteen dat aangeeft.' },
  3: { name: 'De grote cadeautjesstrijd', short: 'Cadeautjesstrijd', intro: 'Houd je favorieten in de gaten. De klok loopt op de achtergrond.' },
}
export const actions: Record<Round, Record<Face, Action>> = {
  1: {
    1: { title: 'Pak een cadeautje', instruction: 'Pak een ingepakt cadeautje van tafel.' },
    2: { title: 'Geef een cadeautje', instruction: 'Geef een cadeautje van tafel aan iemand anders.', targets: 1 },
    3: { title: 'Sla je beurt over', instruction: 'Geef de dobbelsteen door aan de volgende speler.' },
    4: { title: 'Schuif naar links', instruction: 'Iedereen schuift tegelijk één eigen cadeautje naar links, indien mogelijk.' },
    5: { title: 'Pak een cadeautje', instruction: 'Pak een ingepakt cadeautje van tafel.' },
    6: { title: 'Pak en gooi nog eens', instruction: 'Pak een cadeautje van tafel en gooi daarna nogmaals.', extra: true },
  },
  2: {
    1: { title: 'Pak een cadeautje uit', instruction: 'Pak één eigen cadeautje uit.' },
    2: { title: 'Ruil een cadeautje', instruction: 'Ruil één eigen cadeautje met iemand naar keuze.', targets: 1, block: true },
    3: { title: 'Laat iemand uitpakken', instruction: 'Kies iemand anders die één eigen cadeautje moet uitpakken.', targets: 1 },
    4: { title: 'Schuif naar rechts', instruction: 'Iedereen schuift tegelijk één eigen cadeautje naar rechts, indien mogelijk.' },
    5: { title: 'Pak een cadeautje uit', instruction: 'Pak één eigen cadeautje uit.' },
    6: { title: 'Laat twee spelers ruilen', instruction: 'Ruil één cadeautje van elk van twee andere spelers met elkaar.', targets: 2, block: true },
  },
  3: {
    1: { title: 'Ruil een cadeautje', instruction: 'Ruil één eigen cadeautje met iemand naar keuze.', targets: 1, block: true },
    2: { title: 'Geef een cadeautje', instruction: 'Geef één eigen cadeautje aan degene met de minste cadeautjes. Kies zelf bij gelijkstand.', targets: 1 },
    3: { title: 'Schuif naar links', instruction: 'Iedereen schuift tegelijk alle onbeschermde cadeautjes één plaats naar links, indien mogelijk.' },
    4: { title: 'Laat twee spelers ruilen', instruction: 'Kies twee andere spelers die elk één cadeautje met elkaar ruilen.', targets: 2, block: true },
    5: { title: 'Bescherm een cadeautje', instruction: 'Bescherm één eigen cadeautje tot het begin van je volgende beurt.' },
    6: { title: 'Steel en gooi nog eens', instruction: 'Steel één cadeautje naar keuze en gooi daarna nogmaals.', targets: 1, block: true, extra: true },
  },
}
export const isActive = (game: Game | null): game is Game => Boolean(game && !game.ended)
const isPlayable = (game: Game) => !game.ended && game.timer?.paused == null

export function start(config: Config): Game {
  return { config, round: 1, turn: { player: 0, face: null, extra: false }, jokers: config.players.map(() => true), timer: null, ended: false, undo: null }
}

export function roll(game: Game, face: Face): Game {
  if (!isPlayable(game) || game.turn.face !== null || !faces.includes(face)) return game
  return { ...game, turn: { ...game.turn, face } }
}

export function nextTurn(game: Game, extra = false): Turn {
  return { player: extra ? game.turn.player : (game.turn.player + 1) % game.config.players.length, face: null, extra }
}

export function validTargets(game: Game, targets: number[]): boolean {
  const face = game.turn.face
  return face !== null && targets.length === (actions[game.round][face].targets ?? 0)
    && new Set(targets).size === targets.length
    && targets.every(target => Number.isInteger(target) && target >= 0 && target < game.config.players.length && target !== game.turn.player)
}

export function complete(game: Game, targets: number[], skip = false): Game {
  const face = game.turn.face
  if (!isPlayable(game) || face === null || (!skip && !validTargets(game, targets))) return game
  const extra = !skip && actions[game.round][face].extra === true
  return { ...game, turn: nextTurn(game, extra), undo: { turn: game.turn, moved: !skip && !(game.round === 1 && face === 3) } }
}

export function undo(game: Game): Game {
  if (!isPlayable(game) || !game.undo || game.turn.face !== null) return game
  return { ...game, turn: game.undo.turn, undo: null }
}

export type JokerUse = 'repeat' | 'block' | 'protect'

export function canUseJoker(game: Game, player: number, use: JokerUse, targets: number[]): boolean {
  if (!isPlayable(game) || game.jokers[player] !== true) return false
  const face = game.turn.face
  if (use === 'protect') return true
  if (face === null) return false
  if (use === 'repeat') return player === game.turn.player
  const action = actions[game.round][face]
  return action.block === true && validTargets(game, targets)
    && (targets.includes(player) || ((game.round === 2 && face === 2 || game.round === 3 && face === 1) && player === game.turn.player))
}

export function consumeJoker(game: Game, player: number, use: JokerUse, targets: number[]): Game {
  if (!canUseJoker(game, player, use, targets)) return game
  const jokers = game.jokers.map((available, index) => index === player ? false : available)
  let turn = game.turn
  if (use === 'repeat') turn = { ...turn, face: null }
  if (use === 'block') turn = nextTurn(game)
  return { ...game, jokers, turn, undo: null }
}

export function advance(game: Game, now: number): Game {
  if (!isPlayable(game) || game.round === 3 || game.turn.face !== null) return game
  const round = game.round === 1 ? 2 : 3
  const timer = round === 3 ? { deadline: now + game.config.minutes * 60_000, paused: null } : null
  return { ...game, round, timer, turn: { ...game.turn, extra: false }, undo: null }
}

export function reconcile(game: Game, now: number): Game {
  if (game.ended || game.timer?.deadline == null || now < game.timer.deadline) return game
  return { ...game, ended: true, turn: { ...game.turn, face: null, extra: false }, undo: null }
}

export function togglePause(game: Game, now: number): Game {
  const current = reconcile(game, now)
  if (current.ended || !current.timer) return current
  const timer: Timer = current.timer.deadline === null
    ? { deadline: now + current.timer.paused, paused: null }
    : { deadline: null, paused: current.timer.deadline - now }
  return { ...current, timer }
}

export function randomFace(): Face {
  // Rejection sampling avoids the bias of mapping all 256 byte values onto six faces.
  const byte = new Uint8Array(1)
  do { crypto.getRandomValues(byte) } while (byte[0] >= 252)
  return faces[byte[0] % 6]
}
