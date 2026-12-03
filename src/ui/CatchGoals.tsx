import { useId } from 'react'
import type { Lang } from '../i18n'
import { CATCH_GOALS, getCatchGoalProgress } from '../store/catchGoals'
import { useGameStore } from '../store/gameStore'
import './catchGoals.css'

const goals = ['family', 'combo', 'discovery'] as const

const labels: Record<Lang, Record<(typeof goals)[number] | 'heading' | 'complete', string>> = {
  en: {
    heading: 'Capture goals',
    family: 'Catch 3 different species in one evolution family',
    combo: 'Catch 3 Pokémon in one grab',
    discovery: 'Discover your first species',
    complete: 'Complete',
  },
  zh: {
    heading: '捕捉目标',
    family: '捕捉同一进化家族的 3 种不同宝可梦',
    combo: '一次抓到 3 只宝可梦',
    discovery: '发现你的第一种宝可梦',
    complete: '已完成',
  },
}

export function CatchGoals() {
  const headingId = useId()
  const language = useGameStore((state) => state.settings.language)
  const progress = useGameStore((state) => state.progress)
  const copy = labels[language]
  const values = getCatchGoalProgress(progress)

  return (
    <section className="catch-goals" aria-labelledby={headingId}>
      <h3 id={headingId}>{copy.heading}</h3>
      <ul>
        {goals.map((goal) => {
          const complete = values[goal] === CATCH_GOALS[goal]
          return (
            <li key={goal}>
              <span>{copy[goal]}</span>
              <span className={complete ? 'catch-goal-complete' : undefined}>
                {values[goal]}/{CATCH_GOALS[goal]}
                {complete && <>
                  <span aria-hidden="true"> ✓</span>
                  <span className="catch-goal-sr"> {copy.complete}</span>
                </>}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
