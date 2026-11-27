import { useEffect, useRef, type ReactNode } from 'react'
import { faces, rounds, type Face, type Preferences, type Round } from './game'
import type { WakeStatus } from './wakeLock'

const pips: Record<Face, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }

export function Die({ face, className = '' }: { face?: Face | null; className?: string }) {
  return <span className={`die ${className}`} aria-hidden="true">
    {face ? Array.from({ length: 9 }, (_, index) => <i key={index} className={pips[face].includes(index) ? 'pip' : ''} />) : <span>?</span>}
  </span>
}

const symbols = {
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  sound: 'M4 10v4h4l5 4V6l-5 4H4Zm12-1a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12',
  undo: 'M9 5 4 10l5 5m-5-5h10a5 5 0 0 1 0 10h-3',
  screen: 'M4 4h16v12H4Zm4 16h8m-4-4v4',
  gift: 'M3 8h18v4H3zm2 4v8h14v-8M12 8v12m0-12c-7 0-6-6-3-5 1 0 3 3 3 5Zm0 0c7 0 6-6 3-5-1 0-3 3-3 5Z',
  close: 'm6 6 12 12M6 18 18 6',
  pause: 'M9 5v14m6-14v14',
  chevron: 'm7 10 5 5 5-5',
}

export function Icon({ name }: { name: keyof typeof symbols }) {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={symbols[name]} /></svg>
}

export function WakeBadge({ status }: { status: WakeStatus }) {
  const label = {
    active: 'Scherm blijft aan',
    unavailable: 'Schermbeveiliging niet beschikbaar',
    disabled: 'Scherm aanhouden uitgeschakeld',
  }[status]
  return <span className={`wake-badge ${status}`} role="status"><Icon name="screen" />{label}</span>
}

export function RoundTrack({ current }: { current?: Round }) {
  return <ol className="round-track" aria-label="Spelrondes">
    {([1, 2, 3] as const).map(round => <li key={round} data-round={round} aria-current={current === round ? 'step' : undefined}>
      <span>{round}</span>{rounds[round].short}
    </li>)}
  </ol>
}

export function PreferencesFields({ value, change }: { value: Preferences; change: (value: Preferences) => void }) {
  return <div className="preferences">
    <fieldset className="dice-toggle">
      <legend>Dobbelsteen</legend>
      <label><input type="radio" name="dice-mode" checked={value.dice === 'digital'} onChange={() => change({ ...value, dice: 'digital' })} /> Digitaal</label>
      <label><input type="radio" name="dice-mode" checked={value.dice === 'physical'} onChange={() => change({ ...value, dice: 'physical' })} /> Fysiek</label>
    </fieldset>
    {([['sound', 'Spelgeluiden'], ['speech', 'Instructies voorlezen'], ['wake', 'Scherm aanhouden']] as const).map(([key, label]) =>
      <label className="switch-row" key={key}>{label}<input type="checkbox" checked={value[key]}
        onChange={event => change({ ...value, [key]: event.currentTarget.checked })} /><span className="switch" aria-hidden="true" /></label>)}
  </div>
}

export function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return <dialog ref={dialog} aria-labelledby="dialog-title" onCancel={event => { event.preventDefault(); close() }}>
    <div className="dialog-heading">
      <h2 id="dialog-title">{title}</h2>
      <button type="button" className="icon-button" onClick={close} aria-label="Sluiten"><Icon name="close" /></button>
    </div>
    {children}
  </dialog>
}

export function PhysicalDice({ pick }: { pick: (face: Face) => void }) {
  return <div className="physical-dice" aria-label="Gegooid aantal ogen">
    {faces.map(face => <button key={face} aria-label={`${face} ${face === 1 ? 'oog' : 'ogen'}`} onClick={() => pick(face)}>
      <Die face={face} />
    </button>)}
  </div>
}
