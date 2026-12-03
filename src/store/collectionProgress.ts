import { STORAGE_KEYS, TOY, type ToyTypeKey } from '../config/gameConfig'
import { storageSet } from './persistence'

export interface Progress {
  stars: number
  collection: Partial<Record<ToyTypeKey, number>>
  achievements: string[]
  lastCaught: Partial<Record<ToyTypeKey, number>>
  bestCombo: number
}

interface CaptureChange {
  kind: 'capture'
  pokemon: ToyTypeKey[]
  at: number
  achievements: string[]
}

interface ImportChange {
  kind: 'import'
  progress: Progress
}

type ProgressChange = CaptureChange | ImportChange
type ProgressEntry = [key: string, change: ProgressChange]

const backupFormat = 'pokemon-claw3d-pokedex'
const entryPrefix = STORAGE_KEYS.progress + '.entry.'
const entrySuffix = /^(\d{16})[01][0-9a-f]{32}$/
const pending = new Map<string, ProgressChange>()
let lastBaseline: Progress = sanitizeProgress({})
let lastEntries: ProgressEntry[] = []

export const MAX_PROGRESS_BACKUP_BYTES = 2 * 1024 * 1024

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(value)
    && !Object.prototype.hasOwnProperty.call(Object.prototype, value)
}

function isCounter(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isCount(value: unknown): value is number {
  return isCounter(value) && value > 0
}

function isTimestamp(value: unknown): value is number {
  return isCount(value) && value <= 8.64e15
}

function isIdArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isId)
}

function sanitizeProgress(value: unknown): Progress {
  const saved = isObject(value) ? value : {}
  const collection = Object.fromEntries(
    Object.entries(isObject(saved.collection) ? saved.collection : {}).flatMap(([key, count]) =>
      isId(key) && isCount(count) ? [[key, count] as const] : [],
    ),
  )
  const lastCaught = Object.fromEntries(
    Object.entries(isObject(saved.lastCaught) ? saved.lastCaught : {}).flatMap(([key, at]) =>
      Object.prototype.hasOwnProperty.call(collection, key) && isTimestamp(at) ? [[key, at] as const] : [],
    ),
  )
  const achievements = Array.isArray(saved.achievements) ? saved.achievements.filter(isId) : []
  return {
    collection,
    lastCaught,
    stars: isCounter(saved.stars) ? saved.stars : 0,
    achievements: [...new Set(achievements)],
    bestCombo: isCounter(saved.bestCombo) ? saved.bestCombo : 0,
  }
}

function isProgress(value: unknown): value is Progress {
  if (!isObject(value) || !isCounter(value.stars) || !isCounter(value.bestCombo) || !isIdArray(value.achievements)) return false
  const { collection, lastCaught } = value
  return isObject(collection) && Object.entries(collection).every(([key, count]) => isId(key) && isCount(count))
    && isObject(lastCaught) && Object.entries(lastCaught).every(([key, at]) =>
      Object.prototype.hasOwnProperty.call(collection, key) && isTimestamp(at))
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function exportProgress(progress: Progress): string {
  return JSON.stringify({ format: backupFormat, version: 1, progress }, null, 2)
}

export function parseProgressBackup(raw: string): Progress | null {
  if (raw.length > MAX_PROGRESS_BACKUP_BYTES) return null
  const backup = parseJson(raw)
  if (!isObject(backup) || backup.format !== backupFormat || backup.version !== 1 || !isProgress(backup.progress)) return null
  return sanitizeProgress(backup.progress)
}

function parseProgressEntry(raw: string | null): ProgressChange | null {
  const change = parseJson(raw)
  if (!isObject(change)) return null
  if (change.kind === 'import' && isProgress(change.progress)) {
    return { kind: 'import', progress: change.progress }
  }
  if (change.kind === 'capture' && isIdArray(change.pokemon) && isTimestamp(change.at) && isIdArray(change.achievements)) {
    return { kind: 'capture', pokemon: change.pokemon, at: change.at, achievements: change.achievements }
  }
  return null
}

function applyProgressChange(progress: Progress, change: ProgressChange): void {
  if (change.kind === 'import') {
    const { collection, lastCaught, achievements, stars, bestCombo } = change.progress
    for (const [species, count] of Object.entries(collection)) {
      progress.collection[species] = Math.max(progress.collection[species] ?? 0, count ?? 0)
    }
    for (const [species, at] of Object.entries(lastCaught)) {
      progress.lastCaught[species] = Math.max(progress.lastCaught[species] ?? 0, at ?? 0)
    }
    progress.stars = Math.max(progress.stars, stars)
    progress.bestCombo = Math.max(progress.bestCombo, bestCombo)
    progress.achievements = [...new Set([...progress.achievements, ...achievements])]
    return
  }

  for (const species of change.pokemon) {
    progress.collection[species] = Math.min((progress.collection[species] ?? 0) + 1, Number.MAX_SAFE_INTEGER)
    progress.lastCaught[species] = Math.max(progress.lastCaught[species] ?? 0, change.at)
  }
  progress.stars = Math.min(progress.stars + change.pokemon.length * TOY.stars, Number.MAX_SAFE_INTEGER)
  progress.bestCombo = Math.max(progress.bestCombo, change.pokemon.length)
  progress.achievements = [...new Set([...progress.achievements, ...change.achievements])]
}

function readProgressEntries(): ProgressEntry[] {
  try {
    const storage = window.localStorage
    lastBaseline = sanitizeProgress(parseJson(storage.getItem(STORAGE_KEYS.progress)))
    const entries: ProgressEntry[] = []
    for (const key of Object.keys(storage)) {
      if (!key.startsWith(entryPrefix) || !entrySuffix.test(key.slice(entryPrefix.length))) continue
      const change = parseProgressEntry(storage.getItem(key))
      if (change) entries.push([key, change])
    }
    lastEntries = entries
  } catch {
    // Keep the last readable state while storage is unavailable.
  }
  const entries = new Map([...lastEntries, ...pending])
  return [...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
}

function combineProgress(entries: ProgressEntry[]): Progress {
  const progress = sanitizeProgress(lastBaseline)
  for (const [, change] of entries) applyProgressChange(progress, change)
  return progress
}

export function loadProgress(): Progress {
  return combineProgress(readProgressEntries())
}

export function isProgressStorageKey(key: string | null): boolean {
  return key === null || key === STORAGE_KEYS.progress || key.startsWith(entryPrefix)
}

export function retryProgressSave(): boolean {
  for (const [key, change] of pending) {
    if (!storageSet(key, change)) return false
    pending.delete(key)
  }
  return true
}

export function persistProgress(change: ProgressChange): { progress: Progress; saved: boolean } {
  // Each change owns its storage key, so even two simultaneous writes cannot overwrite a capture.
  const entries = readProgressEntries()
  const latestKey = entries[entries.length - 1]?.[0]
  const latestOrder = latestKey ? Number(latestKey.slice(entryPrefix.length, entryPrefix.length + 16)) : 0
  const order = String(latestOrder + 1).padStart(16, '0')
  const kindOrder = change.kind === 'import' ? '0' : '1'
  const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16).padStart(8, '0')).join('')
  pending.set(entryPrefix + order + kindOrder + id, change)
  const saved = retryProgressSave()
  return { progress: loadProgress(), saved }
}
