import { TOY_TYPES } from '../config/gameConfig'
import evolutionFamilies from '../config/pokemonEvolutionFamilies.json'
import type { Progress } from './collectionProgress'

export const CATCH_GOALS = {
  family: 3,
  combo: 3,
  discovery: 1,
} as const

export function getCatchGoalProgress({ collection, bestCombo }: Pick<Progress, 'collection' | 'bestCombo'>) {
  const caught = (species: string) => (collection[species] ?? 0) > 0
  const family = Math.max(0, ...evolutionFamilies.map((members) => members.filter(caught).length))

  return {
    family: Math.min(family, CATCH_GOALS.family),
    combo: Math.min(bestCombo, CATCH_GOALS.combo),
    discovery: TOY_TYPES.some(({ key }) => caught(key)) ? 1 : 0,
  }
}
