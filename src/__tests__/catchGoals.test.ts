import { describe, expect, it } from 'vitest'
import { TOY_TYPE_MAP } from '../config/gameConfig'
import evolutionFamilies from '../config/pokemonEvolutionFamilies.json'
import { getCatchGoalProgress } from '../store/catchGoals'

describe('capture goals', () => {
  it('starts with three unfinished goals', () => {
    expect(getCatchGoalProgress({ collection: {}, bestCombo: 0 })).toEqual({
      family: 0,
      combo: 0,
      discovery: 0,
    })
  })

  it('counts distinct caught species and ignores obsolete collection keys', () => {
    expect(getCatchGoalProgress({
      collection: { removed_species: 1 },
      bestCombo: 0,
    }).discovery).toBe(0)
    expect(getCatchGoalProgress({
      collection: { bulbasaur: 3, ivysaur: 1, charmander: 2, venusaur: 0 },
      bestCombo: 2,
    })).toEqual({ family: 2, combo: 2, discovery: 1 })
  })

  it('connects split evolutions and caps progress at the target', () => {
    expect(getCatchGoalProgress({
      collection: { eevee: 1, vaporeon: 1, jolteon: 1, flareon: 1 },
      bestCombo: 5,
    })).toEqual({ family: 3, combo: 3, discovery: 1 })
  })

  it('includes evolutions of regional forms without counting forms as species', () => {
    expect(getCatchGoalProgress({
      collection: { meowth: 1, persian: 1, perrserker: 1 },
      bestCombo: 0,
    }).family).toBe(3)
  })

  it('maps every family member to a unique catalog species', () => {
    const members = evolutionFamilies.flat()
    expect(new Set(members).size).toBe(members.length)
    expect(members.every((key) => Object.prototype.hasOwnProperty.call(TOY_TYPE_MAP, key))).toBe(true)
  })
})
