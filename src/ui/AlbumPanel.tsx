import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ACHIEVEMENTS, useGameStore } from '../store/gameStore'
import { TOY_TYPES, type ToyTypeDef } from '../config/gameConfig'
import { sound } from '../audio/soundManager'
import { useT } from '../i18n'
import { CatchGoals } from './CatchGoals'
import { PokedexBackup } from './PokedexBackup'
import { PokemonPreview } from './PokemonPreview'
import './album.css'

const ASSET_CREDITS = `${import.meta.env.BASE_URL}cobblemon/credits.json`
const ASSET_LICENSE = `${import.meta.env.BASE_URL}cobblemon/LICENSE-CC-BY-NC-3.0.txt`
const SPECIES = [...TOY_TYPES].sort((a, b) => a.dex - b.dex)
const FILTERS = ['all', 'caught', 'missing'] as const
type Filter = typeof FILTERS[number]

const dexNumber = (n: number) => `#${String(n).padStart(4, '0')}`
const searchKey = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

export function AlbumPanel() {
  const progress = useGameStore((s) => s.progress)
  const closeOverlay = useGameStore((s) => s.closeOverlay)
  const A = useT().album
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [selected, setSelected] = useState<ToyTypeDef | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const detailsRef = useRef<HTMLHeadingElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const collected = SPECIES.filter(({ key }) => (progress.collection[key] ?? 0) > 0).length
  const search = searchKey(query.trim())
  const dexSearch = /^#?\d+$/.test(search) ? Number(search.replace('#', '')) : null
  const visible = SPECIES.filter(({ key, name, dex }) => {
    const owned = (progress.collection[key] ?? 0) > 0
    if ((filter === 'caught' && !owned) || (filter === 'missing' && owned)) return false
    return dexSearch === null ? searchKey(name).includes(search) : dex === dexSearch
  })

  useEffect(() => {
    const opener = document.activeElement
    closeRef.current?.focus()
    return () => {
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [])

  useEffect(() => {
    if (selected) detailsRef.current?.focus()
    else returnFocus.current?.focus()
  }, [selected])

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [query, filter])

  function close() {
    sound.play('click')
    closeOverlay()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      if (selected) setSelected(null)
      else close()
    }
    if (event.key !== 'Tab') return
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input, a[href], summary',
    )).filter((element) => element.getClientRects().length > 0)
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  const lastCaught = selected ? progress.lastCaught[selected.key] : undefined
  return (
    <div className="modal-backdrop album-backdrop">
      <div className="modal album-card" role="dialog" aria-modal="true" aria-label={A.title} onKeyDown={handleKeyDown}>
        <button ref={closeRef} className="modal-close" type="button" aria-label={A.close} onClick={close}>✕</button>
        <header className="album-header">
          <h2>{A.title}</h2>
          <div className="album-totals">
            <p>{A.collected(collected, SPECIES.length)}</p>
            <p className="album-stars">★ {A.stars(progress.stars)}</p>
          </div>
          <progress aria-label={A.completion} value={collected} max={SPECIES.length} />
        </header>

        <div className="album-list" hidden={!!selected}>
          <div className="album-toolbar">
            <input type="search" aria-label={A.search} placeholder={A.search} value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
            <div className="album-filters" role="group" aria-label={A.filter}>
              {FILTERS.map((key) => (
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{A[key]}</button>
              ))}
            </div>
          </div>
          <div className="album-scroll" ref={listRef}>
            <CatchGoals />
            <PokedexBackup />
            {visible.length > 0 ? (
              <ul className="album-grid">
                {visible.map((pokemon) => {
                  const count = progress.collection[pokemon.key] ?? 0
                  const content = <>
                    <span className="album-number">{dexNumber(pokemon.dex)}</span>
                    <b>{pokemon.name}</b>
                    <span>{count > 0 ? `×${count}` : A.notOwned}</span>
                  </>
                  return (
                    <li key={pokemon.key}>
                      {count > 0 ? (
                        <button className="album-cell" type="button" onClick={(event) => {
                          returnFocus.current = event.currentTarget
                          sound.play('click')
                          setSelected(pokemon)
                        }}>{content}</button>
                      ) : <div className="album-cell locked">{content}</div>}
                    </li>
                  )
                })}
              </ul>
            ) : <p className="album-empty" role="status">{filter === 'caught' && collected === 0 ? A.emptyCaught : A.emptyResults}</p>}
            <details className="album-achievements-section">
              <summary>{A.achievements} · {progress.achievements.filter((id) => ACHIEVEMENTS.some((a) => a.id === id)).length}/{ACHIEVEMENTS.length}</summary>
              <div className="album-achievements">
                {ACHIEVEMENTS.map((a) => {
                  const owned = progress.achievements.includes(a.id)
                  return (
                    <div key={a.id} className={`ach-row${owned ? ' owned' : ''}`}>
                      <span aria-hidden="true">{owned ? '🏆' : '🔒'}</span>
                      <div>
                        <b>{A.achv[a.id]?.name ?? a.id}</b>
                        <i>{A.achv[a.id]?.desc ?? ''}</i>
                      </div>
                    </div>
                  )
                })}
              </div>
            </details>
            <p className="album-credits">
              <a href={ASSET_CREDITS} target="_blank" rel="noreferrer">{A.assetCredits}</a>{' · '}
              <a href={ASSET_LICENSE} target="_blank" rel="noreferrer">Cobblemon (CC BY-NC 3.0)</a>
            </p>
          </div>
        </div>

        {selected && (
          <section className="album-detail" aria-labelledby="album-species-name">
            <button type="button" className="album-back" onClick={() => setSelected(null)}>← {A.back}</button>
            <div className="album-detail-heading">
              <span className="album-number">{dexNumber(selected.dex)}</span>
              <h3 id="album-species-name" tabIndex={-1} ref={detailsRef}>{selected.name}</h3>
            </div>
            <PokemonPreview key={selected.key} pokemon={selected} />
            <div className="album-detail-facts">
              <p>{A.copies(progress.collection[selected.key] ?? 0)}</p>
              {lastCaught !== undefined && <p>{A.lastCaught(new Date(lastCaught).toLocaleDateString(document.documentElement.lang || undefined))}</p>}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
