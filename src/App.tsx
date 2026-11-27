import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Die, Dialog, Icon, PhysicalDice, PreferencesFields, RoundTrack, WakeBadge } from './components'
import { actions, advance, canUseJoker, complete, faces, isActive, randomFace, reconcile, roll, rounds, start, togglePause, undo, consumeJoker, validTargets,
  type Config, type Face, type Game, type JokerUse, type Preferences } from './game'
import { isConfig, load, save, type Saved } from './storage'
import { playSound, speak, stopSpeech } from './media'
import { useWakeLock } from './wakeLock'

type Modal = 'settings' | 'install' | 'advance' | 'undo' | 'restart' | 'joker' | null

const confettiColors = ['#edbd70', '#c3595e', '#9f76c1', '#6694c8', '#fff1d2']
const asset = (name: string) => import.meta.env.BASE_URL + name
const title = 'Sinterklaas Dobbelspel'

export function App() {
  const [saved, setSaved] = useState(load)
  const latest = useRef(saved)
  const [screen, setScreen] = useState<'setup' | 'recover' | 'play'>(() => saved.game ? 'recover' : 'setup')
  const [modal, setModal] = useState<Modal>(null)
  const [draft, setDraft] = useState(saved.config)
  const [error, setError] = useState('')
  const [storageFailed, setStorageFailed] = useState(false)
  const [targets, setTargets] = useState<number[]>([])
  const [jokerPlayer, setJokerPlayer] = useState(0)
  const [jokerUse, setJokerUse] = useState<JokerUse>('protect')
  const [markedGift, setMarkedGift] = useState(false)
  const [notice, setNotice] = useState('')
  const [speechFailed, setSpeechFailed] = useState(false)
  const [rolling, setRolling] = useState(false)
  const rollTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const rollInFlight = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const { game, preferences } = saved
  const current = screen === 'play' ? game : null
  const active = isActive(current)
  const paused = current?.timer?.paused != null
  const wakeStatus = useWakeLock(active && preferences.wake)
  const requestedUpdate = useRef(false)
  const [reloadReady, setReloadReady] = useState(false)
  const [shellReady, setShellReady] = useState(false)
  const { needRefresh: [updateReady], offlineReady: [offlineReady], updateServiceWorker } = useRegisterSW({
    onRegisteredSW: (_, registration) => { if (registration?.active) setShellReady(true) },
    onNeedReload() {
      if (requestedUpdate.current && !isActive(latest.current.game)) window.location.reload()
      else setReloadReady(true)
    },
  })
  const action = current?.turn.face ? actions[current.round][current.turn.face] : undefined
  const player = current?.config.players[current.turn.player]
  const roundLabel = current ? rounds[current.round].name : ''
  const stage = current?.ended ? 'finale' : paused ? 'pause' : action ? 'instruction' : screen
  const focusKey = `${stage}/${current?.round ?? 0}/${current?.turn.player ?? ''}`
  const previousFocusKey = useRef(focusKey)

  const commit = useCallback((next: Saved) => {
    latest.current = next
    setStorageFailed(!save(next))
    setSaved(next)
  }, [])
  const apply = useCallback((operation: (game: Game, now: number) => Game) => {
    const snapshot = latest.current
    if (!snapshot.game) return false
    const now = Date.now()
    const checked = reconcile(snapshot.game, now)
    const next = checked.ended ? checked : operation(checked, now)
    if (next !== snapshot.game) commit({ ...snapshot, game: next })
    if (next.ended && !snapshot.game.ended) setModal(null)
    return checked !== next
  }, [commit])

  const deadline = game?.ended ? null : game?.timer?.deadline
  useEffect(() => {
    if (deadline == null) return
    let timer: ReturnType<typeof setTimeout>
    const check = () => {
      clearTimeout(timer)
      if (Date.now() >= deadline) apply(value => value)
      else timer = setTimeout(check, Math.min(deadline - Date.now(), 30_000))
    }
    check()
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', check)
    window.addEventListener('focus', check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pageshow', check)
      window.removeEventListener('focus', check)
    }
  }, [deadline, apply])

  useEffect(() => () => clearTimeout(rollTimeout.current), [])
  useEffect(() => {
    if (focusKey === previousFocusKey.current) return
    previousFocusKey.current = focusKey
    heading.current?.focus()
  }, [focusKey])

  const speechText = current?.ended
    ? `De cadeautjesstrijd is voorbij! Verdeel de cadeautjes zodat iedereen er ${current.config.presents} krijgt.`
    : paused ? 'Het spel staat op pauze.'
      : action ? `${player}, ${action.instruction}`
        : current ? `Ronde ${current.round}. ${roundLabel}. ${player}, ${current.turn.extra ? 'je mag nog een keer gooien' : 'jij bent aan de beurt'}.` : ''

  const announce = useCallback((text: string) => {
    setSpeechFailed(speak(text, () => setSpeechFailed(true)) === 'unavailable')
  }, [])
  useEffect(() => {
    if (preferences.speech && speechText) announce(speechText)
    return stopSpeech
  }, [preferences.speech, speechText, announce])

  const ended = current?.ended === true
  useEffect(() => {
    if (ended && latest.current.preferences.sound) playSound('finale')
  }, [ended])

  function changePreferences(next: Preferences) {
    if (next.speech && !latest.current.preferences.speech) announce(speechText || 'Voorlezen staat aan.')
    commit({ ...latest.current, preferences: next })
  }

  function changeDraft(next: Config) {
    setDraft(next)
    setError('')
    if (isConfig(next)) commit({ ...latest.current, config: next })
  }

  function begin(event: FormEvent) {
    event.preventDefault()
    const config = { ...draft, players: draft.players.map(name => name.trim()) }
    if (!isConfig(config)) {
      setError('Geef iedere speler een unieke naam en controleer de aantallen.')
      return
    }
    if (preferences.sound) playSound('round')
    commit({ ...latest.current, config, game: start(config) })
    setNotice('')
    setTargets([])
    setScreen('play')
  }

  function restart() {
    setModal(null)
    setDraft(latest.current.config)
    commit({ ...latest.current, game: null })
    setTargets([])
    setNotice('')
    setScreen('setup')
  }

  function pick(face: Face) {
    if (apply(value => roll(value, face))) {
      setTargets([])
      setNotice('')
    }
  }

  function digitalRoll() {
    if (rollInFlight.current || !current || current.turn.face !== null) return
    if (preferences.sound) playSound('roll')
    const result = randomFace()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      pick(result)
      return
    }
    rollInFlight.current = true
    setRolling(true)
    rollTimeout.current = setTimeout(() => {
      pick(result)
      rollInFlight.current = false
      setRolling(false)
    }, 460)
  }

  function finishInstruction(skip = false) {
    if (apply(value => complete(value, targets, skip))) {
      setTargets([])
      setNotice('')
    }
  }

  function openJoker() {
    if (!current) return
    const uses = ['block', 'repeat', 'protect'] as const
    const first = uses.flatMap(use => current.config.players.map((_, index) => ({ index, use })))
      .find(option => canUseJoker(current, option.index, option.use, targets))
    if (!first) return
    setMarkedGift(false)
    setJokerPlayer(first.index)
    setJokerUse(first.use)
    setModal('joker')
  }

  function confirmJoker() {
    if (jokerUse === 'protect' && !markedGift) return
    if (apply(value => consumeJoker(value, jokerPlayer, jokerUse, targets))) {
      setNotice('Eet nu je gouden pepernoot op!')
      if (jokerUse !== 'protect') setTargets([])
    }
    setModal(null)
  }

  function changeRound() {
    if (apply(advance)) {
      if (preferences.sound) playSound('round')
      setNotice('')
      setTargets([])
    }
    setModal(null)
  }

  const close = () => setModal(null)
  const anyJoker = current?.jokers.some(Boolean) ?? false
  const modalTitle = {
    settings: 'Instellingen', install: 'Installeer het spel', advance: 'Klaar voor de volgende ronde?',
    undo: 'Laatste actie ongedaan maken?', restart: 'Nieuw spel starten?', joker: 'Gouden pepernoot',
  }
  const showUpdate = (updateReady || reloadReady) && !isActive(game)
  function loadUpdate() {
    if (isActive(latest.current.game)) return
    if (reloadReady) window.location.reload()
    else {
      requestedUpdate.current = true
      void updateServiceWorker(true)
    }
  }

  return <div className="site">
    <a className="skip-link" href="#main">Naar het spel</a>
    <header className="site-header">
      <div className="brand"><img src={asset('icon-192.png')} alt="" /><span>Pakjesavond<small>Het Sinterklaas Dobbelspel</small></span></div>
      <button className="header-button" onClick={() => setModal('settings')} disabled={rolling}><Icon name="settings" /><span>Instellingen</span></button>
    </header>

    <main id="main" className={`layout ${screen === 'play' ? 'playing' : ''}`} data-round={current?.round ?? 1}>
      <aside className="intro" aria-label="Pakjesavond">
        <div className="intro-copy">
          <span className="eyebrow"><i /> SAMEN AAN TAFEL <i /></span>
          <p className="hero-title">Sinterklaas<br /><em>Dobbelspel</em></p>
          <p className="intro-text">Gooien, uitpakken en ruilen.<br />Een pakjesavond vol verrassingen.</p>
        </div>
        <img className="hero-art" src={asset('pakjesavond.webp')} alt="" />
        <RoundTrack current={current?.round} />
      </aside>

      <section className="board" aria-label="Speelbord">
        {screen === 'setup' && <form className="card setup" onSubmit={begin}>
          <div className="card-kicker"><Icon name="gift" /> SPEL VOORBEREIDEN</div>
          <h1 ref={heading} tabIndex={-1}>Klaar voor pakjesavond?</h1>
          <p className="card-intro">Zet de cadeautjes op tafel. Begin bij de eerste speler en vul de namen met de klok mee in.</p>
          <div className="setup-grid">
            <label>Spelers<select value={draft.players.length} onChange={event => {
              const count = Number(event.currentTarget.value)
              changeDraft({ ...draft, players: Array.from({ length: count }, (_, index) => draft.players[index] ?? `Speler ${index + 1}`) })
            }}>
              {Array.from({ length: 11 }, (_, index) => index + 2).map(count => <option key={count}>{count}</option>)}
            </select></label>
            <label>Cadeaus p.p.<input type="number" min="1" max="10" required value={draft.presents || ''} onChange={event => {
              const presents = Number(event.currentTarget.value)
              changeDraft({ ...draft, presents, maximum: Math.max(draft.maximum, presents) })
            }} /></label>
            <label>Finale (min)<input type="number" min="1" max="90" required value={draft.minutes || ''} onChange={event => changeDraft({ ...draft, minutes: Number(event.currentTarget.value) })} /></label>
          </div>
          <fieldset className="player-fields">
            <legend>Wie spelen er mee?</legend>
            <div className="name-grid">
              {draft.players.map((name, index) => <label key={index}>
                <span aria-hidden="true">{index + 1}</span>
                <input aria-label={`Naam speler ${index + 1}`} maxLength={32} required value={name}
                  onChange={event => changeDraft({ ...draft, players: draft.players.map((item, position) => position === index ? event.currentTarget.value : item) })} />
              </label>)}
            </div>
          </fieldset>
          <details className="setup-options">
            <summary>Dobbelsteen en spelopties <Icon name="chevron" /></summary>
            <PreferencesFields value={preferences} change={changePreferences} />
            <label className="maximum-field">Maximaal per speler
              <input type="number" required min={draft.presents || 1} max="20" value={draft.maximum || ''} onChange={event => changeDraft({ ...draft, maximum: Number(event.currentTarget.value) })} />
            </label>
          </details>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="start-row"><output aria-label="Cadeautjes op tafel"><Icon name="gift" /> <strong>{draft.presents * draft.players.length}</strong> cadeautjes op tafel</output>
            <button className="primary" type="submit">Start het spel <Icon name="arrow" /></button></div>
        </form>}

        {screen === 'recover' && game && <section className="card recovery">
          <div className="card-kicker"><Icon name="gift" /> OPGESLAGEN SPEL</div>
          <h1 ref={heading} tabIndex={-1}>{game.ended ? 'Bekijk de finale' : 'Verder met pakjesavond?'}</h1>
          <p className="card-intro">Ronde {game.round} · {rounds[game.round].name} · {game.config.players.length} spelers</p>
          <button className="primary" onClick={() => { apply(value => value); setScreen('play') }}>Spel hervatten <Icon name="arrow" /></button>
          <button className="secondary" onClick={() => setModal('restart')}>Nieuw spel starten</button>
        </section>}

        {current && <section className={`card game-card ${ended ? 'finale' : ''}`}>
          {ended ? <>
            <div className="confetti" aria-hidden="true">{Array.from({ length: 38 }, (_, index) => <i key={index} style={{
              left: `${(index * 37) % 100}%`, background: confettiColors[index % confettiColors.length],
              animationDelay: `${(index % 8) * 0.1}s`, animationDuration: `${2 + (index % 8) * 0.18}s`, rotate: `${index * 43}deg`,
            }} />)}</div>
            <div className="card-kicker"><Icon name="gift" /> DE FINALE</div>
            <h1 ref={heading} tabIndex={-1}>Fijne pakjesavond!</h1>
            <p className="card-intro">De cadeautjesstrijd is voorbij. Verdeel de cadeautjes zodat iedereen er <strong>{current.config.presents}</strong> krijgt.</p>
            <ol className="final-steps">
              <li>Laat blijvend beschermde cadeautjes bij de eigenaar. Ze tellen mee voor het eindtotaal.</li>
              <li>Wie te veel heeft, geeft om de beurt een cadeautje aan wie er te weinig heeft, totdat iedereen er {current.config.presents} heeft.</li>
            </ol>
            <button className="primary" onClick={() => setModal('restart')}>Nieuw spel starten <Icon name="arrow" /></button>
          </> : <>
            <div className="game-top">
              <div><div className="card-kicker">RONDE {current.round} VAN 3</div><p className="round-name">{roundLabel}</p></div>
              {current.round === 3 && !paused && <button className="icon-button pause-button" onClick={() => apply(togglePause)} disabled={rolling}
                aria-label="Pauzeren" title="Pauzeren"><Icon name="pause" /></button>}
            </div>
            {paused ? <div className="turn-area paused">
              <h1 ref={heading} tabIndex={-1}>Spel gepauzeerd</h1>
              <p>De timer staat stil. Ga verder zodra iedereen klaarzit.</p>
              <button className="primary" onClick={() => apply(togglePause)}>Spel hervatten <Icon name="arrow" /></button>
            </div> : <div className="turn-area">
              <div className="turn-heading"><p>{current.turn.extra ? 'EXTRA WORP' : 'AAN DE BEURT'}</p><h1 ref={action ? undefined : heading} tabIndex={-1}>{player}</h1></div>
              {action ? <>
                <div className="instruction"><Die face={current.turn.face} className="result-die" />
                  <div><span className="result-label" id="roll-result">GEGOOID · {current.turn.face}</span><h2 ref={heading} tabIndex={-1} aria-describedby="roll-result roll-instruction">{action.title}</h2><p id="roll-instruction">{action.instruction}</p></div>
                </div>
                {action.targets && <fieldset className="targets">
                  <legend>{action.targets === 1 ? 'Kies één speler' : 'Kies twee verschillende spelers'}</legend>
                  <div>{current.config.players.map((name, index) => index !== current.turn.player && <button key={index} type="button"
                    className="target" aria-pressed={targets.includes(index)} onClick={() => setTargets(previous =>
                      previous.includes(index) ? previous.filter(item => item !== index) : action.targets === 1 ? [index] : previous.length < 2 ? [...previous, index] : previous)}>{name}</button>)}</div>
                </fieldset>}
                {current.round === 3 && current.turn.face === 5 && <p className="help">Leg een herkenbaar teken bij het cadeautje. Laat het liggen bij een extra worp.</p>}
                <div className="action-row">
                  {!(current.round === 1 && current.turn.face === 3) && <button className="secondary" onClick={() => finishInstruction(true)}>Kan niet, sla over</button>}
                  <button className="primary" onClick={() => finishInstruction()} disabled={!validTargets(current, targets)}>
                    {current.round === 1 && current.turn.face === 3 ? 'Volgende speler' : 'Uitgevoerd'} <Icon name="arrow" />
                  </button>
                </div>
              </> : <>
                {preferences.dice === 'digital' ? <>
                  <div className="dice-stage"><span aria-hidden="true">✦</span><Die face={rolling ? faces[5] : 5} className={rolling ? 'rolling large-die' : 'large-die'} /><span aria-hidden="true">✧</span></div>
                  <button className="primary roll-button" onClick={digitalRoll} disabled={rolling}>{rolling ? 'Dobbelsteen rolt…' : current.turn.extra ? 'Gooi nog een keer' : 'Gooi de dobbelsteen'} <Icon name="arrow" /></button>
                </> : <><p className="physical-label">Gooi met je eigen dobbelsteen en kies het aantal ogen.</p><PhysicalDice pick={pick} /></>}
                {current.round === 3 && !current.turn.extra && <p className="help">Verwijder je tijdelijke bescherming aan het begin van je beurt.</p>}
              </>}
            </div>}

            <div className="game-tools">
              <button className="joker-button" disabled={!anyJoker || paused || rolling} onClick={openJoker}>
                <img src={asset('pepernoot.webp')} alt="" /><span>Gouden pepernoot<small>{current.jokers.filter(Boolean).length} van {current.jokers.length} over</small></span>
              </button>
              <div className="tool-actions">
                <button className="icon-button" disabled={rolling} aria-label="Lees instructie voor" title="Lees instructie voor"
                  onClick={() => announce(speechText)}><Icon name="sound" /></button>
                <button className="icon-button" aria-label="Laatste actie ongedaan maken" title="Laatste actie ongedaan maken"
                  disabled={!current.undo || current.turn.face !== null || paused || rolling} onClick={() => setModal('undo')}><Icon name="undo" /></button>
              </div>
            </div>
            <ul className="player-jokers" aria-label="Gouden pepernoot per speler">
              {current.config.players.map((name, index) => <li key={index} className={current.jokers[index] ? '' : 'spent'}>
                <span aria-hidden="true">●</span> {name}<span className="visually-hidden">, {current.jokers[index] ? 'joker beschikbaar' : 'joker gebruikt'}</span>
              </li>)}
            </ul>
            <div className="game-secondary">
              <details><summary>Spelregels <Icon name="chevron" /></summary>
                <p>{rounds[current.round].intro} Voer de acties aan tafel uit.</p>
                <ul>
                  <li>Beschermde cadeautjes blijven liggen bij stelen, ruilen en doorschuiven. Zet een herkenbaar teken bij een beschermd cadeau.</li>
                  <li>Neem een net geruild of gestolen cadeau bij de eerstvolgende actie niet meteen terug.</li>
                  <li>Iedereen heeft maximaal {current.config.maximum} cadeaus. Sla een actie over als die niet kan.</li>
                  {current.round === 3 && <>
                    <li>Iedereen houdt minstens één cadeau. Schuif alleen door als dat tegelijk voor iedereen kan binnen deze grenzen.</li>
                    <li>Een tijdelijke bescherming vervalt bij het begin van je volgende gewone beurt.</li>
                  </>}
                  <li>Gebruik voor blijvende bescherming een ander teken dan voor tijdelijke bescherming.</li>
                </ul>
              </details>
              {current.round < 3 && !paused && <button className="link-button" disabled={Boolean(action) || rolling}
                onClick={() => setModal('advance')}>{current.round === 1 ? 'Alles uitgedeeld?' : 'Alles uitgepakt?'}</button>}
            </div>
          </>}
        </section>}

        {notice && !ended && screen === 'play' && <p className="toast" role="status">{notice}</p>}
        {speechFailed && (preferences.speech || screen === 'play') && <p className="toast" role="status">Voorlezen is niet beschikbaar met een Nederlandse stem op dit apparaat.</p>}
        {storageFailed && <p className="toast" role="status">Opslaan lukt niet. Houd deze app open om je spel te bewaren.</p>}
        <div className="board-footer">
          {active ? <WakeBadge status={wakeStatus} /> : <span className="footer-decoration" aria-hidden="true">✦</span>}
          <button className="footer-button" onClick={() => setModal('install')} disabled={rolling}>App installeren</button>
          {showUpdate && <button className="footer-button" onClick={loadUpdate}>Update laden</button>}
        </div>
      </section>
    </main>
    <footer className="site-footer"><span /> <p>{title}</p> <span /></footer>

    {modal && (modal !== 'joker' && modal !== 'undo' && modal !== 'advance' || active) && <Dialog title={modalTitle[modal]} close={close}>
      {modal === 'settings' && <>
        <PreferencesFields value={preferences} change={changePreferences} />
        <p className="help">Je kunt één apparaat voor het hele gezelschap gebruiken.</p>
        {active && <button className="secondary" onClick={() => setModal('restart')}>Nieuw spel starten</button>}
      </>}
      {modal === 'install' && <>
        <p><strong>Android:</strong> open het menu van Chrome en kies <em>Toevoegen aan startscherm</em> of <em>App installeren</em>.</p>
        <p><strong>iPhone of iPad:</strong> tik in Safari op <em>Deel</em> en kies <em>Zet op beginscherm</em>.</p>
        <p>{offlineReady || shellReady ? 'Het spel is klaar voor offline gebruik.' : 'Open het spel eerst online en geef de app tijd om op te slaan voor offline gebruik.'}</p>
      </>}
      {modal === 'restart' && <>
        <p>Het opgeslagen spel wordt gewist. Je instellingen en spelersnamen blijven bewaard.</p>
        <div className="dialog-actions"><button className="secondary" onClick={close}>Annuleren</button><button className="primary" onClick={restart}>Nieuw spel starten</button></div>
      </>}
      {modal === 'advance' && current && <>
        <p>{current.round === 1 ? 'Liggen er geen ingepakte cadeautjes meer midden op tafel?' : 'Zijn alle cadeautjes uitgepakt? Zorg dat iedereen minstens één cadeautje heeft. De verborgen klok begint zodra je de finale start.'}</p>
        <div className="dialog-actions"><button className="secondary" onClick={close}>Nog niet</button><button className="primary" onClick={changeRound}>Start ronde {current.round + 1}</button></div>
      </>}
      {modal === 'undo' && <>
        <p>{current?.undo?.moved ? 'Draai de actie aan tafel eerst terug en bevestig daarna.' : 'Bevestig om terug te keren naar de vorige worp.'}</p>
        <div className="dialog-actions"><button className="secondary" onClick={close}>Annuleren</button>
          <button className="primary" onClick={() => { apply(undo); setTargets([]); setNotice(''); close() }}>Actie terugdraaien</button></div>
      </>}
      {modal === 'joker' && current && <>
        <p>Iedere speler heeft één gouden pepernoot voor het hele spel. Gebruik hem vóór je de actie uitvoert.</p>
        <label className="joker-select">Van welke speler?
          <select value={jokerPlayer} onChange={event => {
            const index = Number(event.currentTarget.value)
            setMarkedGift(false)
            setJokerPlayer(index)
            setJokerUse((['block', 'repeat', 'protect'] as const).find(use => canUseJoker(current, index, use, targets)) ?? 'protect')
          }}>{current.config.players.map((name, index) => <option key={index} value={index} disabled={!current.jokers[index]}>{name}</option>)}</select>
        </label>
        <fieldset className="joker-options">
          <legend>Waarvoor gebruik je hem?</legend>
          {([['block', 'Blokkeer deze ruil of diefstal'], ['repeat', 'Gooi deze worp opnieuw'], ['protect', 'Bescherm één eigen cadeau blijvend']] as const).map(([use, label]) =>
            <label key={use}><input type="radio" name="joker-use" checked={jokerUse === use} disabled={!canUseJoker(current, jokerPlayer, use, targets)}
              onChange={() => { setMarkedGift(false); setJokerUse(use) }} /> {label}</label>)}
        </fieldset>
        {jokerUse === 'protect' && <label className="gift-confirm"><input type="checkbox" checked={markedGift}
          onChange={event => setMarkedGift(event.currentTarget.checked)} /> Ik heb een eigen cadeautje gemarkeerd. Het telt mee bij de eindverdeling.</label>}
        {jokerUse === 'block' && <p className="help">De actie vervalt en de volgende speler is aan de beurt.</p>}
        <div className="dialog-actions"><button className="secondary" onClick={close}>Annuleren</button><button className="primary" onClick={confirmJoker}
          disabled={!canUseJoker(current, jokerPlayer, jokerUse, targets) || jokerUse === 'protect' && !markedGift}>Gebruik pepernoot</button></div>
      </>}
    </Dialog>}
  </div>
}
