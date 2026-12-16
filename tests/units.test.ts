import { describe, expect, it } from 'vitest'
import type { Answer, Question } from '../src/model'
import { emptyRt, getProp, newQuestion, setProp } from '../src/model'
import { getUnits, gradeNumerical, setUnitMode, setUnits, unitChoice, unitMode, unitsXml } from '../src/units'

const answer = (value: string, fraction = '100', tol?: string): Answer => ({
  k: 'answer',
  fraction,
  rt: emptyRt('html', value),
  extra: tol === undefined ? [] : [`<tolerance>${tol}</tolerance>`],
})

function numerical(answers: Answer[] = [answer('3.5', '100', '0.1')]): Question {
  const q = newQuestion('numerical', 'cat', 0)
  q.answers = answers
  return q
}

const withUnits = (q: Question, mode: 'optional' | 'graded' = 'graded') => {
  setUnits(q, [
    { name: 'm', multiplier: '1' },
    { name: 'cm', multiplier: '100' },
  ])
  setUnitMode(q, mode)
  return q
}

describe('unités : lecture et écriture', () => {
  it('question sans bloc <units> : aucune unité, mode « none »', () => {
    const q = numerical()
    expect(getUnits(q)).toEqual([])
    expect(unitMode(q)).toBe('none')
    expect(unitChoice(q)).toBe(false)
  })

  it('lit nom et multiplicateur, 1 par défaut si vide ou absent', () => {
    const q = numerical()
    q.extra.push('<units><unit><multiplier> 0.01 </multiplier><unit_name>cm</unit_name></unit><unit><unit_name>m</unit_name></unit><unit><multiplier></multiplier><unit_name>km</unit_name></unit></units>')
    expect(getUnits(q)).toEqual([
      { name: 'cm', multiplier: '0.01' },
      { name: 'm', multiplier: '1' },
      { name: 'km', multiplier: '1' },
    ])
  })

  it('setUnits : écrit, remplace, puis supprime le bloc avec une liste vide', () => {
    const q = numerical()
    q.extra.push('<other/>')
    setUnits(q, [{ name: 'N', multiplier: '1' }])
    expect(q.extra).toHaveLength(2)
    setUnits(q, [{ name: 'kN', multiplier: '1000' }])
    expect(q.extra).toHaveLength(2)
    expect(getUnits(q)).toEqual([{ name: 'kN', multiplier: '1000' }])
    setUnits(q, [])
    expect(q.extra).toEqual(['<other/>'])
    expect(() => setUnits(q, [])).not.toThrow()
  })

  it('échappe & < > et les relit à l’identique', () => {
    const q = numerical()
    const units = [{ name: 'a<b & c>d', multiplier: '1' }]
    expect(unitsXml(units)).toContain('a&lt;b &amp; c&gt;d')
    setUnits(q, units)
    expect(getUnits(q)).toEqual(units)
  })
})

describe('unités : modes', () => {
  it('aller-retour none -> optional -> graded -> none', () => {
    const q = numerical()
    setUnitMode(q, 'optional')
    expect(unitMode(q)).toBe('optional')
    expect(getProp(q, 'unitgradingtype')).toBe('0')
    expect(getProp(q, 'showunits')).toBe('0')
    expect(getUnits(q)).toHaveLength(1) // une unité vide est créée pour pouvoir la modifier

    setUnitMode(q, 'graded')
    expect(unitMode(q)).toBe('graded')
    expect(getProp(q, 'unitgradingtype')).toBe('1')
    expect(getProp(q, 'unitpenalty')).toBe('0.1')
    expect(getProp(q, 'unitsleft')).toBe('0')

    setUnitMode(q, 'none')
    expect(unitMode(q)).toBe('none')
    expect(getProp(q, 'showunits')).toBe('3')
    expect(getProp(q, 'unitgradingtype')).toBe('0')
  })

  it('conserve un type de notation 2, une pénalité et un showunits existants', () => {
    const q = numerical()
    setProp(q, 'unitgradingtype', '2')
    setProp(q, 'showunits', '2')
    setProp(q, 'unitpenalty', '0.25')
    setUnitMode(q, 'graded')
    expect(getProp(q, 'unitgradingtype')).toBe('2')
    expect(getProp(q, 'showunits')).toBe('2')
    expect(getProp(q, 'unitpenalty')).toBe('0.25')
  })

  it('ne remplace pas des unités déjà présentes', () => {
    const q = numerical()
    setUnits(q, [{ name: 'N', multiplier: '1' }])
    setUnitMode(q, 'graded')
    expect(getUnits(q)).toEqual([{ name: 'N', multiplier: '1' }])
  })

  it('showunits = 3 donne « none » même avec des unités ; unités présentes sans showunits : optional', () => {
    const q = numerical()
    setUnits(q, [{ name: 'N', multiplier: '1' }])
    expect(unitMode(q)).toBe('optional')
    setProp(q, 'showunits', '3')
    expect(unitMode(q)).toBe('none')
  })

  it('unitChoice : seulement en mode noté avec showunits 1 ou 2', () => {
    const q = withUnits(numerical())
    expect(unitChoice(q)).toBe(false) // showunits 0 : l'étudiant tape l'unité
    setProp(q, 'showunits', '1')
    expect(unitChoice(q)).toBe(true)
    setProp(q, 'showunits', '2')
    expect(unitChoice(q)).toBe(true)
    setUnitMode(q, 'optional')
    expect(unitChoice(q)).toBe(false)
  })
})

describe('gradeNumerical : sans unités', () => {
  it('accepte la valeur dans la tolérance (bornes comprises)', () => {
    const q = numerical()
    expect(gradeNumerical(q, '3.5').fraction).toBe(1)
    expect(gradeNumerical(q, '3.6').fraction).toBe(1)
    expect(gradeNumerical(q, '3.4').fraction).toBe(1)
    expect(gradeNumerical(q, '3.7').fraction).toBe(0)
    expect(gradeNumerical(q, '3.7').answer).toBeUndefined()
  })

  it('virgule décimale et espaces', () => {
    expect(gradeNumerical(numerical(), '  3,5 ').fraction).toBe(1)
  })

  it('notation scientifique et signe', () => {
    const q = numerical([answer('-2e3')])
    expect(gradeNumerical(q, '-2e3').fraction).toBe(1)
    expect(gradeNumerical(q, '-2000').fraction).toBe(1)
    expect(gradeNumerical(q, '2000').fraction).toBe(0)
  })

  it('texte non numérique : 0', () => {
    expect(gradeNumerical(numerical(), 'abc')).toEqual({ fraction: 0, unitProblem: '' })
    expect(gradeNumerical(numerical(), '').fraction).toBe(0)
  })

  it('réponses à crédit partiel et joker *', () => {
    const q = numerical([answer('1', '100'), answer('2', '50'), answer('*', '10')])
    expect(gradeNumerical(q, '1').fraction).toBe(1)
    expect(gradeNumerical(q, '2').fraction).toBe(0.5)
    expect(gradeNumerical(q, '99').fraction).toBeCloseTo(0.1)
  })

  it('en mode « none », un texte autour du nombre est ignoré', () => {
    expect(gradeNumerical(numerical(), '3.5 m').fraction).toBe(1)
  })
})

describe('gradeNumerical : avec unités', () => {
  it('divise par le multiplicateur de l’unité tapée (350 cm = 3.5 m)', () => {
    const q = withUnits(numerical())
    const r = gradeNumerical(q, '350 cm')
    expect(r.fraction).toBe(1)
    expect(r.unitProblem).toBe('')
    expect(gradeNumerical(q, '3,5m').fraction).toBe(1)
    expect(gradeNumerical(q, '300 cm').fraction).toBe(0)
  })

  it('unité inconnue : 0 même si la valeur est bonne', () => {
    const q = withUnits(numerical())
    expect(gradeNumerical(q, '3.5 kg')).toEqual({ fraction: 0, unitProblem: 'inconnue' })
    expect(gradeNumerical(withUnits(numerical(), 'optional'), '3.5 kg').unitProblem).toBe('inconnue')
  })

  it('unité absente en mode noté, type 1 : pénalité proportionnelle à la note obtenue', () => {
    const q = withUnits(numerical([answer('3.5', '50')]))
    setProp(q, 'unitpenalty', '0.2')
    const r = gradeNumerical(q, '3.5')
    expect(r.unitProblem).toBe('absente')
    expect(r.fraction).toBeCloseTo(0.4) // 0.5 * (1 - 0.2)
  })

  it('unité absente en mode noté, type 2 : pénalité soustraite de la note', () => {
    const q = withUnits(numerical([answer('3.5', '50')]))
    setProp(q, 'unitgradingtype', '2')
    setProp(q, 'unitpenalty', '0.2')
    expect(gradeNumerical(q, '3.5').fraction).toBeCloseTo(0.3) // 0.5 - 0.2
  })

  it('la pénalité ne rend jamais la note négative', () => {
    const q = withUnits(numerical([answer('3.5', '10')]))
    setProp(q, 'unitgradingtype', '2')
    setProp(q, 'unitpenalty', '0.5')
    expect(gradeNumerical(q, '3.5').fraction).toBe(0)
  })

  it('unité absente en mode facultatif : aucune pénalité', () => {
    const q = withUnits(numerical(), 'optional')
    const r = gradeNumerical(q, '3.5')
    expect(r.fraction).toBe(1)
    expect(r.unitProblem).toBe('')
  })

  it('valeur fausse : 0 quelle que soit l’unité', () => {
    const q = withUnits(numerical())
    expect(gradeNumerical(q, '9').fraction).toBe(0)
  })

  it('unité choisie dans la liste (unitChoice) : le texte saisi reste un nombre', () => {
    const q = withUnits(numerical())
    setProp(q, 'showunits', '1')
    expect(gradeNumerical(q, '350', 'cm').fraction).toBe(1)
    expect(gradeNumerical(q, '3.5', 'm').fraction).toBe(1)
    expect(gradeNumerical(q, '3.5', '').unitProblem).toBe('absente')
    expect(gradeNumerical(q, '3.5', 'kg').unitProblem).toBe('inconnue')
  })
})
