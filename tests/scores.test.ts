import { describe, expect, it } from 'vitest'
import { newQuestion, type Question } from '../src/model'
import { fmtMin, parseScores, scoreLabel, stats, statsLabel } from '../src/scores'

const q = (difficulty?: number, minutes?: number): Question => {
  const x = newQuestion('multichoice', 'cat', 0)
  x.meta.difficulty = difficulty
  x.meta.minutes = minutes
  return x
}
const one = () => 1

describe('parseScores', () => {
  it('lit les clés numériques, id_origine et « T:titre », avec difficulté et temps', () => {
    const r = parseScores(
      JSON.stringify([
        { cle: '10', difficulte: 3, temps_min: 2 },
        { id_origine: 11, difficulte: 1 },
        { cle: 'T:Ma question', temps_min: 4 },
        { titre: 'Autre', difficulte: 5, temps_min: 1 },
        { nom: 'Via nom', difficulte: 2 },
      ]),
    )
    expect(r).toEqual([
      { origine: 10, titre: '', difficulty: 3, minutes: 2 },
      { origine: 11, titre: '', difficulty: 1, minutes: undefined },
      { origine: null, titre: 'Ma question', difficulty: undefined, minutes: 4 },
      { origine: null, titre: 'Autre', difficulty: 5, minutes: 1 },
      { origine: null, titre: 'Via nom', difficulty: 2, minutes: undefined },
    ])
  })
  it('arrondit la difficulté à l’entier et rejette ce qui sort de 1 à 5', () => {
    const r = parseScores('[{"cle":"1","difficulte":3.4},{"cle":"2","difficulte":0},{"cle":"3","difficulte":6},{"cle":"4","difficulte":"abc"},{"cle":"5","difficulte":"4"}]')
    expect(r?.map((s) => s.difficulty)).toEqual([3, undefined, undefined, undefined, 4])
  })
  it('arrondit le temps au demi-minute et rejette les valeurs nulles, négatives ou non numériques', () => {
    const r = parseScores('[{"cle":"1","temps_min":2.3},{"cle":"2","temps_min":2.6},{"cle":"3","temps_min":0},{"cle":"4","temps_min":-3},{"cle":"5","temps_min":"x"}]')
    expect(r?.map((s) => s.minutes)).toEqual([2.5, 2.5, undefined, undefined, undefined])
  })
  it('lit un temps écrit en chaîne, avec une virgule ou un point décimal', () => {
    const r = parseScores('[{"cle":"1","difficulte":2,"temps_min":"1,5"},{"cle":"2","temps_min":" 2.5 "},{"cle":"3","temps_min":"1,5,2"}]')
    expect(r).toEqual([
      { origine: 1, titre: '', difficulty: 2, minutes: 1.5 },
      { origine: 2, titre: '', difficulty: undefined, minutes: 2.5 },
      { origine: 3, titre: '', difficulty: undefined, minutes: undefined },
    ])
  })
  it('ignore les entrées sans identifiant ni titre', () => {
    expect(parseScores('[{"difficulte":3},{"cle":"9","difficulte":3}]')).toEqual([{ origine: 9, titre: '', difficulty: 3, minutes: undefined }])
  })
  it('rend null si ce n’est pas un fichier de scores', () => {
    expect(parseScores('nope')).toBeNull()
    expect(parseScores('[]')).toBeNull()
    expect(parseScores('{"difficulte":3}')).toBeNull()
    expect(parseScores('[{"cle":"1"}]')).toBeNull()
    expect(parseScores('[1,2]')).toBeNull()
  })
})

describe('fmtMin', () => {
  it('écrit les minutes avec une virgule décimale', () => {
    expect(fmtMin(2.5)).toBe('2,5 min')
    expect(fmtMin(45)).toBe('45 min')
  })
  it('passe en heures dès 60 minutes, minutes sur deux chiffres', () => {
    expect(fmtMin(60)).toBe('1 h 00')
    expect(fmtMin(65)).toBe('1 h 05')
    expect(fmtMin(150)).toBe('2 h 30')
  })
})

describe('scoreLabel', () => {
  it('combine difficulté et temps', () => {
    expect(scoreLabel(q(3, 2))).toBe('D3 · 2 min')
  })
  it('n’écrit que ce qui existe', () => {
    expect(scoreLabel(q(4))).toBe('D4')
    expect(scoreLabel(q(undefined, 1.5))).toBe('1,5 min')
    expect(scoreLabel(q())).toBe('')
  })
})

describe('stats', () => {
  it('calcule moyenne, temps total et répartition par difficulté', () => {
    const s = stats([q(2, 1), q(4, 2.5), q(4, 1)], one)
    expect(s.mean).toBeCloseTo(10 / 3)
    expect(s.minutes).toBe(4.5)
    expect(s.levels).toEqual([0, 0, 1, 0, 2, 0])
    expect(s.noDifficulty).toBe(0)
    expect(s.noMinutes).toBe(0)
  })
  it('pondère la moyenne par les points de chaque question', () => {
    const [a, b] = [q(1), q(5)]
    const s = stats([a, b], (x) => (x === a ? 3 : 1))
    expect(s.mean).toBe(3)
    expect(s.weighted).toBe((1 * 3 + 5 * 1) / 4)
  })
  it('compte les questions sans difficulté ou sans temps, sans les inclure dans la moyenne', () => {
    const s = stats([q(3, 2), q(undefined, 3), q(5)], one)
    expect(s.mean).toBe(4)
    expect(s.noDifficulty).toBe(1)
    expect(s.noMinutes).toBe(1)
    expect(s.minutes).toBe(5)
  })
  it('rend null sans aucune difficulté, et sans planter sur une liste vide', () => {
    expect(stats([q(undefined, 2)], one)).toMatchObject({ mean: null, weighted: null, noDifficulty: 1 })
    expect(stats([], one)).toMatchObject({ mean: null, weighted: null, minutes: 0, noDifficulty: 0, noMinutes: 0 })
  })
  it('rend une moyenne pondérée nulle si tous les points sont nuls', () => {
    expect(stats([q(3)], () => 0)).toMatchObject({ mean: 3, weighted: null })
  })
})

describe('statsLabel', () => {
  it('résume difficulté moyenne et temps', () => {
    expect(statsLabel(stats([q(2, 30), q(3, 60)], one))).toBe('difficulté 2,5 · 1 h 30')
  })
  it('omet ce qui manque', () => {
    expect(statsLabel(stats([q(undefined, 10)], one))).toBe('10 min')
    expect(statsLabel(stats([q(4)], one))).toBe('difficulté 4')
    expect(statsLabel(stats([], one))).toBe('')
  })
})
