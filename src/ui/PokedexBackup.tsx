import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useT } from '../i18n'
import { MAX_PROGRESS_BACKUP_BYTES } from '../store/collectionProgress'
import { useGameStore } from '../store/gameStore'

type Feedback = 'imported' | 'invalid' | 'readError' | 'saved'

export function PokedexBackup() {
  const copy = useT().album.backup
  const failed = useGameStore((state) => state.progressSaveFailed)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [reading, setReading] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const details = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    if (failed && details.current) details.current.open = true
  }, [failed])

  function download() {
    const backup = useGameStore.getState().exportPokedex()
    const url = URL.createObjectURL(new Blob([backup], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'pokemon-claw3d-pokedex.json'
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    if (file.size > MAX_PROGRESS_BACKUP_BYTES) {
      setFeedback('invalid')
      return
    }
    setReading(true)
    setFeedback(null)
    try {
      const result = useGameStore.getState().importPokedex(await file.text())
      if (result !== 'unsaved') setFeedback(result === 'saved' ? 'imported' : 'invalid')
    } catch {
      setFeedback('readError')
    } finally {
      setReading(false)
    }
  }

  function retry() {
    const saved = useGameStore.getState().retryPokedexSave()
    setFeedback(saved ? 'saved' : null)
  }

  return (
    <details className="album-backup" ref={details}>
      <summary>{copy.title}{failed && <span aria-hidden="true"> ⚠</span>}</summary>
      <p>{copy.hint}</p>
      <div className="album-backup-buttons">
        <button type="button" onClick={download}>{copy.export}</button>
        <button type="button" disabled={reading} onClick={() => fileInput.current?.click()}>{copy.import}</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={upload} />
        {failed && <button type="button" onClick={retry}>{copy.retry}</button>}
      </div>
      {failed && <p className="album-backup-warning" role="alert">{copy.unsaved}</p>}
      {feedback && <p role="status">{copy[feedback]}</p>}
    </details>
  )
}
