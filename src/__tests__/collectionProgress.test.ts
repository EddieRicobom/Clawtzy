import { beforeEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEYS, TOY, TOY_TYPES } from '../config/gameConfig'
import { exportProgress, loadProgress, parseProgressBackup, persistProgress, retryProgressSave } from '../store/collectionProgress'

const [species] = TOY_TYPES

describe('collection persistence', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('restores legacy captures, stars and achievements without inventing dates', () => {
    localStorage.setItem(STORAGE_KEYS.progress, JSON.stringify({
      collection: { [species.key]: 3 }, stars: 6, achievements: ['firstWin'],
    }))

    expect(loadProgress()).toEqual({
      collection: { [species.key]: 3 }, stars: 6, lastCaught: {}, achievements: ['firstWin'], bestCombo: 0,
    })
  })

  it('retains usable progress when individual saved fields are invalid', () => {
    localStorage.setItem(STORAGE_KEYS.progress, JSON.stringify({
      collection: { [species.key]: 3, invalid: '2', negative: -1 },
      stars: null,
      lastCaught: { [species.key]: 1_800_000_000_000, invalid: 1_810_000_000_000 },
      achievements: ['firstWin', false, 'firstWin'],
    }))

    expect(loadProgress()).toEqual({
      collection: { [species.key]: 3 },
      stars: 0,
      lastCaught: { [species.key]: 1_800_000_000_000 },
      achievements: ['firstWin'],
      bestCombo: 0,
    })
  })

  it('records repeat catches and restores them after the game reloads', async () => {
    vi.resetModules()
    const { useGameStore } = await import('../store/gameStore')
    useGameStore.setState({ status: 'READY', toys: [{ id: 0, status: 'inBox', spawn: [0, 0, 0], type: species.key }] })
    useGameStore.getState().startGrab()
    useGameStore.getState().setToysStatus([0], 'out')
    useGameStore.getState().finishRound({ timeMs: 9_000, prizeIds: [0] })
    useGameStore.getState().setStatus('READY')
    useGameStore.getState().startGrab()
    useGameStore.getState().setToysStatus([0], 'out')
    useGameStore.getState().finishRound({ timeMs: 8_000, prizeIds: [0] })
    useGameStore.getState().closeResult()
    expect(useGameStore.getState().status).toBe('COMPLETED')
    useGameStore.getState().restartGame()

    vi.resetModules()
    const { useGameStore: reloadedStore } = await import('../store/gameStore')
    const { progress } = reloadedStore.getState()
    expect(progress.collection[species.key]).toBe(2)
    expect(progress.stars).toBe(2 * TOY.stars)
    expect(progress.lastCaught[species.key]).toBeGreaterThan(0)
    expect(progress.achievements).toContain('firstWin')
  })

  it('credits every prize in one round, including duplicates of a species, exactly once per toy', async () => {
    vi.resetModules()
    const { useGameStore } = await import('../store/gameStore')
    const other = TOY_TYPES[1].key
    const toy = (id: number, type: string) => ({ id, type, spawn: [0, 0, 0] as [number, number, number], status: 'inBox' as const })
    useGameStore.setState({ status: 'READY', coins: 5, toys: [toy(0, species.key), toy(1, other), toy(2, species.key), toy(3, other)] })
    const { startGrab, setToysStatus, finishRound } = useGameStore.getState()
    startGrab()
    setToysStatus([0, 1], 'out')
    setToysStatus([2], 'out')
    finishRound({ timeMs: 8_000, prizeIds: [0, 1, 2, 2, 3] })
    finishRound({ timeMs: 8_000, prizeIds: [0, 1, 2] })
    const { resultInfo, successes, coins } = useGameStore.getState()
    expect(resultInfo?.pokemon).toEqual([species.key, other, species.key])
    expect(resultInfo?.newPokemon).toEqual([species.key, other])
    expect(successes).toBe(1)
    expect(coins).toBe(6)
    expect(loadProgress().collection).toEqual({ [species.key]: 2, [other]: 1 })
    expect(loadProgress().stars).toBe(3 * TOY.stars)
    expect(loadProgress().bestCombo).toBe(3)
  })

  it('validates backup content and merges without counting the same backup twice', () => {
    const other = TOY_TYPES[1].key
    const previous = { ...loadProgress(), collection: { [species.key]: 2, [other]: 1 }, bestCombo: 3 }
    const backup = exportProgress(previous)
    const progress = parseProgressBackup(backup)
    expect(progress).toEqual(previous)
    expect(parseProgressBackup(backup.replace('"version": 1', '"version": 2'))).toBeNull()
    expect(parseProgressBackup(backup.replace(/: 2,/, ': -2,'))).toBeNull()
    expect(parseProgressBackup('not JSON')).toBeNull()
    persistProgress({ kind: 'capture', pokemon: [other, other], at: Date.now(), achievements: [] })
    if (!progress) throw new Error('Backup did not parse')
    persistProgress({ kind: 'import', progress })
    persistProgress({ kind: 'import', progress })
    expect(loadProgress().collection).toEqual({ [species.key]: 2, [other]: 2 })
    expect(loadProgress().bestCombo).toBe(3)
  })

  it('keeps a failed write available to export and retries it exactly once', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('No available storage', 'QuotaExceededError')
    })
    try {
      const result = persistProgress({ kind: 'capture', pokemon: [species.key], at: Date.now(), achievements: [] })
      expect(result.saved).toBe(false)
      expect(localStorage.length).toBe(0)
      expect(parseProgressBackup(exportProgress(loadProgress()))?.collection[species.key]).toBe(1)
      expect(retryProgressSave()).toBe(true)
      expect(retryProgressSave()).toBe(true)
      expect(localStorage.length).toBe(1)
      expect(loadProgress().collection[species.key]).toBe(1)
    } finally {
      write.mockRestore()
    }
  })

  it('keeps both captures when two tabs write at the same time', async () => {
    vi.resetModules()
    const secondTab = await import('../store/collectionProgress')
    const capture = { kind: 'capture' as const, pokemon: [species.key], at: Date.now(), achievements: [] }
    const originalSetItem = Storage.prototype.setItem
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(function (this: Storage, key, value) {
      expect(secondTab.persistProgress(capture).saved).toBe(true)
      originalSetItem.call(this, key, value)
    })
    try {
      expect(persistProgress(capture).saved).toBe(true)
      expect(localStorage.length).toBe(2)
      expect(secondTab.loadProgress().collection[species.key]).toBe(2)
    } finally {
      write.mockRestore()
    }
  })
})
