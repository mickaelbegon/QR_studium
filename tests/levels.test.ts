import { describe, expect, it } from 'vitest'
import { LEVELS, levelCounts, levelInfo, levelOf, parseLevels, withLevel } from '../src/levels'
import { newQuestion, type Question } from '../src/model'

const q = (tags: string[] = []): Question => ({ ...newQuestion('multichoice', 'cat', 0), tags, hasTags: tags.length > 0 })

describe('levelOf', () => {
  it('lit le niveau dans les étiquettes, sans tenir compte de la casse ni des espaces', () => {
    expect(levelOf(q(['cours 1', ' Niveau-Applique ']))).toBe('applique')
  })
  it('reconnaît les niveaux composés (sait-comment)', () => {
    expect(levelOf(q(['niveau-sait-comment']))).toBe('sait-comment')
  })
  it('rend une chaîne vide sans étiquette de niveau ou avec un niveau inconnu', () => {
    expect(levelOf(q())).toBe('')
    expect(levelOf(q(['niveau-expert', 'sait']))).toBe('')
  })
})

describe('withLevel', () => {
  it('pose l’étiquette en gardant les autres et marque la question comme étiquetée', () => {
    const r = withLevel(q(), 'comprend')
    expect(r.tags).toEqual(['niveau-comprend'])
    expect(r.hasTags).toBe(true)
  })
  it('remplace le niveau existant : jamais deux étiquettes niveau-…', () => {
    const r = withLevel(q(['a', 'niveau-sait', 'NIVEAU-analyse', 'b']), 'applique')
    expect(r.tags).toEqual(['a', 'b', 'niveau-applique'])
    expect(levelOf(r)).toBe('applique')
  })
  it('retire le niveau quand on passe une chaîne vide', () => {
    expect(withLevel(q(['x', 'niveau-sait']), '').tags).toEqual(['x'])
  })
  it('ignore un niveau inconnu (mais retire l’ancien)', () => {
    expect(withLevel(q(['niveau-sait']), 'inconnu').tags).toEqual([])
  })
  it('ne modifie pas la question d’origine', () => {
    const base = q(['niveau-sait'])
    withLevel(base, 'analyse')
    expect(base.tags).toEqual(['niveau-sait'])
  })
  it('conserve hasTags si la question en avait déjà', () => {
    expect(withLevel(q(['x']), '').hasTags).toBe(true)
  })
})

describe('parseLevels', () => {
  it('accepte la clé numérique, id_origine, la clé « T:titre » et le champ titre', () => {
    const r = parseLevels(
      JSON.stringify([
        { cle: '12', niveau: 'sait' },
        { id_origine: 34, niveau: 'comprend' },
        { cle: 'T:Ma question', niveau: 'analyse' },
        { titre: 'Autre', niveau: 'applique' },
      ]),
    )
    expect(r).toEqual([
      { origine: 12, titre: '', level: 'sait' },
      { origine: 34, titre: '', level: 'comprend' },
      { origine: null, titre: 'Ma question', level: 'analyse' },
      { origine: null, titre: 'Autre', level: 'applique' },
    ])
  })
  it('normalise la casse et les espaces du niveau (« Sait comment »)', () => {
    expect(parseLevels('[{"cle":"1","niveau":"  Sait Comment "}]')).toEqual([{ origine: 1, titre: '', level: 'sait-comment' }])
  })
  it('ignore les entrées sans clé ou avec un niveau inconnu, garde les autres', () => {
    const r = parseLevels('[{"niveau":"sait"},{"cle":"5","niveau":"génie"},{"cle":"6","niveau":"sait"}]')
    expect(r).toEqual([{ origine: 6, titre: '', level: 'sait' }])
  })
  it('rend null pour un JSON invalide, vide, non tableau ou sans champ niveau', () => {
    expect(parseLevels('pas du json')).toBeNull()
    expect(parseLevels('[]')).toBeNull()
    expect(parseLevels('{"cle":"1","niveau":"sait"}')).toBeNull()
    expect(parseLevels('[{"cle":"1"}]')).toBeNull()
    expect(parseLevels('[{"cle":"1","niveau":3}]')).toBeNull()
    expect(parseLevels('[null]')).toBeNull()
  })
})

describe('levelCounts et levelInfo', () => {
  it('compte par niveau dans l’ordre de LEVELS et à part les questions sans niveau', () => {
    const r = levelCounts([q(['niveau-sait']), q(['niveau-sait']), q(['niveau-analyse']), q(), q(['niveau-bidon'])])
    expect(r.counts).toEqual(LEVELS.map((l) => (l.key === 'sait' ? 2 : l.key === 'analyse' ? 1 : 0)))
    expect(r.none).toBe(2)
  })
  it('rend zéro partout pour une liste vide', () => {
    expect(levelCounts([])).toEqual({ counts: [0, 0, 0, 0, 0], none: 0 })
  })
  it('retrouve la description d’un niveau', () => {
    expect(levelInfo('applique')?.label).toBe('Applique')
    expect(levelInfo('zzz')).toBeUndefined()
  })
})
