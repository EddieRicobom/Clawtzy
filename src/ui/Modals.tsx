import { useCallback, useEffect, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { remainingToys, useGameStore } from '../store/gameStore'
import { sound } from '../audio/soundManager'
import { useT } from '../i18n'
import { refs } from '../store/refs'
import { GRIP, COIN, TOY_TYPE_MAP, type ToyTypeKey } from '../config/gameConfig'
import { createShareCard, downloadShareCard } from '../utils/shareCard'
import { PokemonPreview } from './PokemonPreview'
import './result-theme.css'

const burstColors = ['#f3c97a', '#fa6a70', '#9ce4c7', '#fff5dc']

function CapturedPokemon({ prizes, newPokemon }: { prizes: ToyTypeKey[]; newPokemon: ToyTypeKey[] }) {
  const t = useT()
  const [active, setActive] = useState(0)
  const [ready, setReady] = useState(-1)
  const [allowReveal, setAllowReveal] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [reveal, setReveal] = useState(allowReveal && prizes.length > 1)
  const previewSettled = useCallback(() => setReady(active), [active])
  const pokemon = TOY_TYPE_MAP[prizes[active]]
  const multi = prizes.length > 1
  const title = multi ? t.result.multiTitle(prizes.length) : t.result.successTitle
  const isNew = (index: number) => newPokemon.includes(prizes[index]) && prizes.indexOf(prizes[index]) === index

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const stopForReducedMotion = () => {
      setAllowReveal(!motion.matches)
      if (motion.matches) setReveal(false)
    }
    motion.addEventListener('change', stopForReducedMotion)
    return () => motion.removeEventListener('change', stopForReducedMotion)
  }, [])

  useEffect(() => {
    if (!reveal || active === prizes.length - 1 || ready !== active) return
    const timer = window.setTimeout(() => setActive(active + 1), 1260)
    return () => window.clearTimeout(timer)
  }, [active, prizes.length, ready, reveal])

  function inspect(index: number) {
    setReveal(false)
    if (index !== active) {
      setReady(-1)
      setActive(index)
    }
  }

  return (
    <>
      <header className={`result-catch-heading${multi ? ' combo-heading' : ''}`}>
        {multi && (
          <div className="catch-burst" aria-hidden="true">
            {Array.from({ length: 14 }, (_, index) => {
              const angle = (index / 14) * Math.PI * 2
              const style = {
                '--burst-x': `${Math.cos(angle) * (80 + (index % 3) * 25)}px`,
                '--burst-y': `${Math.sin(angle) * (46 + (index % 3) * 10)}px`,
                '--burst-color': burstColors[index % burstColors.length],
                '--burst-delay': `${(index % 3) * 55}ms`,
              } as CSSProperties
              return <span key={index} style={style} />
            })}
          </div>
        )}
        <p className={multi ? 'combo-label' : undefined}>{title}</p>
        <h2 id="capture-result-title">
          {multi && <span className="capture-sr-label">{title} · </span>}
          {pokemon.name}
        </h2>
        <p className="capture-species-meta">
          <span className="album-number">#{String(pokemon.dex).padStart(4, '0')}</span>
          {isNew(active) && <span className="capture-new-label">{t.result.newSpecies}</span>}
        </p>
      </header>
      <div className="capture-preview-stage" onPointerDown={() => setReveal(false)} onFocusCapture={() => setReveal(false)}>
        <div key={active} className={ready === active ? 'capture-model-revealed' : undefined}>
          <PokemonPreview pokemon={pokemon} onSettled={previewSettled} />
        </div>
      </div>
      {multi && (
        <>
          <div className="capture-picker" role="group" aria-label={t.result.pickCapture}>
            {prizes.map((key, index) => (
              <button
                type="button"
                key={index}
                onClick={() => inspect(index)}
                aria-pressed={index === active}
                aria-label={t.result.inspectCapture(index + 1, prizes.length, TOY_TYPE_MAP[key].name)
                  + (isNew(index) ? ` · ${t.result.newSpecies}` : '')}
              >
                <span aria-hidden="true">{index + 1}</span> {TOY_TYPE_MAP[key].name}
                {isNew(index) && <span className="capture-picker-new" aria-hidden="true"> ✦</span>}
              </button>
            ))}
          </div>
          {allowReveal && (
            <button type="button" className="capture-stop-reveal" onClick={() => {
              if (reveal && active < prizes.length - 1) setReveal(false)
              else {
                inspect(0)
                setReveal(true)
              }
            }}>
              {reveal && active < prizes.length - 1 ? t.result.stopReveal : t.result.replayReveal}
            </button>
          )}
        </>
      )}
    </>
  )
}

export function ResultModal() {
  const resultInfo = useGameStore((s) => s.resultInfo)
  const successes = useGameStore((s) => s.successes)
  const toys = useGameStore((s) => s.toys)
  const coins = useGameStore((s) => s.coins)
  const progressSaveFailed = useGameStore((s) => s.progressSaveFailed)
  const playAgain = useGameStore((s) => s.playAgain)
  const closeResult = useGameStore((s) => s.closeResult)
  const openOverlay = useGameStore((s) => s.openOverlay)
  const t = useT()
  if (!resultInfo) return null
  const ok = resultInfo.result === 'success'
  const remaining = remainingToys(toys)
  const prizes = resultInfo.pokemon
  const multi = prizes.length > 1

  function dismiss() {
    sound.play('click')
    closeResult()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      dismiss()
    }
    if (event.key !== 'Tab') return
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (event.shiftKey && event.target === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  return (
    <div className="modal-backdrop see-through">
      <div
        className={`modal result-card ${ok ? 'success' : 'fail'}${prizes.length ? ' with-preview' : ''}${multi ? ' multi-catch' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="capture-result-title"
        onKeyDown={handleKeyDown}
      >
        <button
          className="modal-close"
          aria-label={t.result.close}
          onClick={dismiss}
          autoFocus={remaining > 0 && coins === 0}
        >
          ✕
        </button>
        {prizes.length ? <CapturedPokemon prizes={prizes} newPokemon={resultInfo.newPokemon} /> : (
          <>
            <div className="result-icon" aria-hidden>{ok ? '🎉' : '💨'}</div>
            <h2 id="capture-result-title">{ok ? t.result.successTitle : t.result.failTitle}</h2>
          </>
        )}
        <p>
          {ok
            ? t.result.successBody(t.result.seconds((resultInfo.timeMs / 1000).toFixed(1)), successes, remaining)
            : resultInfo.slipped
              ? t.result.slipReasons[resultInfo.slipReason ?? 'weakGrip']
              : resultInfo.bounced
                ? t.result.bounced
                : t.result.failBody}
        </p>
        {ok && <p className="hint-text">{t.result.coinReward(COIN.winReward)}</p>}
        {progressSaveFailed && (
          <div>
            <p className="result-save-warning" role="status">{t.result.saveFailed}</p>
            <button type="button" className="capture-stop-reveal" onClick={() => openOverlay('album')}>
              {t.album.title}
            </button>
          </div>
        )}
        {!ok && refs.slipStreak >= GRIP.pityAfter && (
          <p className="hint-text">{t.result.pityReady}</p>
        )}
        {coins === 0 && <p className="hint-text">{t.result.noCoins}</p>}
        <div className="btn-row">
          <button
            className="btn"
            onClick={() => {
              sound.play('click')
              openOverlay('confirmRestart')
            }}
          >
            {t.result.restart}
          </button>
          <button
            className="btn primary"
            autoFocus={remaining === 0 || coins > 0}
            disabled={remaining > 0 && coins === 0}
            onClick={() => {
              sound.play('click')
              playAgain()
            }}
          >
            {remaining > 0 ? t.result.playAgain : t.result.viewSummary}
          </button>
        </div>
        {ok && (
          <button
            className="share-link"
            onClick={async () => {
              sound.play('click')
              const card = await createShareCard({
                title: multi ? t.result.multiTitle(prizes.length) : t.result.successTitle,
                toyLine: t.share.toyLine(successes),
                statLine: t.share.statLine(t.result.seconds((resultInfo.timeMs / 1000).toFixed(1))),
                footer: t.share.footer,
              })
              if (card) downloadShareCard(card)
            }}
          >
            📤 {t.share.button}
          </button>
        )}
      </div>
    </div>
  )
}

export function PauseMenu() {
  const resume = useGameStore((s) => s.resume)
  const openOverlay = useGameStore((s) => s.openOverlay)
  const overlay = useGameStore((s) => s.overlay)
  const t = useT()
  if (overlay !== 'none') return null

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t.pause.aria}>
      <div className="modal">
        <h2>{t.pause.title}</h2>
        <div className="menu-list">
          <button className="btn primary" autoFocus onClick={() => { sound.play('click'); resume() }}>
            {t.pause.resume}
          </button>
          <button className="btn" onClick={() => { sound.play('click'); openOverlay('settings') }}>
            {t.pause.settings}
          </button>
          <button className="btn" onClick={() => { sound.play('click'); openOverlay('history') }}>
            {t.pause.history}
          </button>
          <button className="btn" onClick={() => { sound.play('click'); openOverlay('help') }}>
            {t.pause.help}
          </button>
          <button className="btn danger" onClick={() => { sound.play('click'); openOverlay('confirmRestart') }}>
            {t.pause.restart}
          </button>
        </div>
      </div>
    </div>
  )
}

export function CompletedScreen() {
  const attempts = useGameStore((s) => s.attempts)
  const successes = useGameStore((s) => s.successes)
  const stats = useGameStore((s) => s.stats)
  const restartGame = useGameStore((s) => s.restartGame)
  const t = useT()

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t.completed.aria}>
      <div className="modal result-card success">
        <div className="result-icon" aria-hidden>🏆</div>
        <h2>{t.completed.title}</h2>
        <p>
          {t.completed.body(
            attempts,
            successes,
            stats.fastestTime != null ? t.result.seconds((stats.fastestTime / 1000).toFixed(1)) : null,
          )}
        </p>
        <button className="btn primary" autoFocus onClick={() => { sound.play('click'); restartGame() }}>
          {t.completed.restart}
        </button>
      </div>
    </div>
  )
}

export function ConfirmRestart() {
  const restartGame = useGameStore((s) => s.restartGame)
  const closeOverlay = useGameStore((s) => s.closeOverlay)
  const t = useT()
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t.confirmRestart.aria}>
      <div className="modal">
        <h2>{t.confirmRestart.title}</h2>
        <p>{t.confirmRestart.body}</p>
        <div className="btn-row">
          <button className="btn" autoFocus onClick={() => { sound.play('click'); closeOverlay() }}>
            {t.confirmRestart.cancel}
          </button>
          <button className="btn danger" onClick={() => { sound.play('click'); restartGame() }}>
            {t.confirmRestart.confirm}
          </button>
        </div>
      </div>
    </div>
  )
}

export function HelpModal() {
  const closeOverlay = useGameStore((s) => s.closeOverlay)
  const t = useT()
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t.help.aria}>
      <div className="modal help-card">
        <h2>{t.help.title}</h2>
        <ul className="help-list">
          {t.help.items.map(([k, v]) => (
            <li key={k}>
              <b>{k}</b> · {v}
            </li>
          ))}
        </ul>
        <button className="btn primary" autoFocus onClick={() => { sound.play('click'); closeOverlay() }}>
          {t.help.ok}
        </button>
      </div>
    </div>
  )
}

export function ErrorScreen() {
  const errorMessage = useGameStore((s) => s.errorMessage)
  const retryFromError = useGameStore((s) => s.retryFromError)
  const t = useT()
  const msg = errorMessage === 'contextLost' ? t.error.contextLost : errorMessage ?? t.error.unknown
  return (
    <div className="screen error-screen" role="alert">
      <div className="result-icon" aria-hidden>⚠️</div>
      <h2>{t.error.title}</h2>
      <p>{msg}</p>
      <div className="btn-row">
        <button className="btn" onClick={() => window.location.reload()}>{t.error.refresh}</button>
        <button className="btn primary" onClick={retryFromError}>{t.error.retry}</button>
      </div>
    </div>
  )
}

export function UnsupportedScreen() {
  const reason = useGameStore((s) => s.unsupportedReason)
  const t = useT()
  const msg = reason === 'initFail' ? t.unsupported.initFail : t.unsupported.noWebgl
  return (
    <div className="screen error-screen" role="alert">
      <div className="result-icon" aria-hidden>🚫</div>
      <h2>{t.unsupported.title}</h2>
      <p>{msg}</p>
      <p className="hint-text">{t.unsupported.hint}</p>
    </div>
  )
}
