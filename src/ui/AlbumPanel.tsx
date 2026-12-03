import { ACHIEVEMENTS, useGameStore } from '../store/gameStore'
import { TOY_TYPES } from '../config/gameConfig'
import { sound } from '../audio/soundManager'
import { useT } from '../i18n'

const ASSET_CREDITS = `${import.meta.env.BASE_URL}cobblemon/credits.json`
const ASSET_LICENSE = `${import.meta.env.BASE_URL}cobblemon/LICENSE-CC-BY-NC-3.0.txt`

/** Collection album: toy catalogue with rarity, owned counts, stars, and achievements */
export function AlbumPanel() {
  const progress = useGameStore((s) => s.progress)
  const closeOverlay = useGameStore((s) => s.closeOverlay)
  const t = useT()
  const A = t.album
  const collected = TOY_TYPES.filter(({ key }) => (progress.collection[key] ?? 0) > 0).length

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={A.title}>
      <div className="modal album-card">
        <button
          className="modal-close"
          aria-label="close"
          onClick={() => {
            sound.play('click')
            closeOverlay()
          }}
        >
          ✕
        </button>
        <h2>{A.title}</h2>
        <p>{A.collected(collected, TOY_TYPES.length)}</p>
        <p className="album-stars">⭐ {progress.stars}</p>
        <div className="album-grid">
          {TOY_TYPES.map((toy) => {
            const count = progress.collection[toy.key] ?? 0
            const owned = count > 0
            return (
              <div key={toy.key} className={`album-cell${owned ? '' : ' locked'}`}>
                <span className="album-number">#{String(toy.dex).padStart(4, '0')}</span>
                <b>{toy.name}</b>
                <em>{owned ? `×${count}` : A.notOwned}</em>
              </div>
            )
          })}
        </div>
        <h3>{A.achievements}</h3>
        <div className="album-achievements">
          {ACHIEVEMENTS.map((a) => {
            const owned = progress.achievements.includes(a.id)
            return (
              <div key={a.id} className={`ach-row${owned ? ' owned' : ''}`}>
                <span>{owned ? '🏆' : '🔒'}</span>
                <div>
                  <b>{A.achv[a.id]?.name ?? a.id}</b>
                  <i>{A.achv[a.id]?.desc ?? ''}</i>
                </div>
              </div>
            )
          })}
        </div>
        <p className="album-credits">
          <a href={ASSET_CREDITS} target="_blank" rel="noreferrer">{A.assetCredits}</a>{' · '}
          <a href={ASSET_LICENSE} target="_blank" rel="noreferrer">CC BY-NC 3.0</a>
        </p>
      </div>
    </div>
  )
}
