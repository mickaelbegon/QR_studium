import { describe, expect, it } from 'vitest'
import { newQuestion, type Question } from '../src/model'
import { parseTagFile, tagFamily, withFamilyTag } from '../src/tagFile'

const q = (tags: string[] = []): Question => ({ ...newQuestion('multichoice', 'cat', 0), tags, hasTags: tags.length > 0 })

describe('tagFamily', () => {
  it('rend le préfixe jusqu’au premier tiret, tiret compris, en minuscules', () => {
    expect(tagFamily('papier-facile')).toBe('papier-')
    expect(tagFamily(' Papier-Adapter-2 ')).toBe('papier-')
  })
  it('rend une chaîne vide sans tiret, avec tiret initial ou final', () => {
    expect(tagFamily('simple')).toBe('')
    expect(tagFamily('-x')).toBe('')
    expect(tagFamily('papier-')).toBe('')
  })
})

describe('parseTagFile', () => {
  it('lit les clés numériques, id_origine, « T:titre » et titre', () => {
    const r = parseTagFile(
      JSON.stringify([
        { cle: '7', etiquette: 'papier-facile' },
        { id_origine: 8, etiquette: 'papier-adapter' },
        { cle: 'T:Une question', etiquette: 'examen-final' },
        { titre: 'Titre seul', etiquette: 'examen-mi' },
      ]),
    )
    expect(r).toEqual([
      { origine: 7, titre: '', tag: 'papier-facile' },
      { origine: 8, titre: '', tag: 'papier-adapter' },
      { origine: null, titre: 'Une question', tag: 'examen-final' },
      { origine: null, titre: 'Titre seul', tag: 'examen-mi' },
    ])
  })
  it('normalise l’étiquette : minuscules, espaces remplacés par des tirets', () => {
    expect(parseTagFile('[{"cle":"1","etiquette":" Papier Très Facile "}]')?.[0].tag).toBe('papier-très-facile')
  })
  it('ignore les familles réservées (id-, source-, variante-, niveau-)', () => {
    const r = parseTagFile(
      JSON.stringify(['id-1', 'source-x', 'variante-b', 'niveau-sait', 'ok-1'].map((etiquette) => ({ cle: '1', etiquette }))),
    )
    expect(r?.map((e) => e.tag)).toEqual(['ok-1'])
  })
  it('ignore les étiquettes sans famille et les entrées sans clé', () => {
    const r = parseTagFile('[{"cle":"1","etiquette":"sansfamille"},{"etiquette":"a-b"},{"cle":"2","etiquette":"a-b"}]')
    expect(r).toEqual([{ origine: 2, titre: '', tag: 'a-b' }])
  })
  it('rend null pour un contenu qui n’est pas un fichier d’étiquettes', () => {
    expect(parseTagFile('xx')).toBeNull()
    expect(parseTagFile('[]')).toBeNull()
    expect(parseTagFile('{}')).toBeNull()
    expect(parseTagFile('[{"cle":"1"}]')).toBeNull()
    expect(parseTagFile('[{"cle":"1","etiquette":5}]')).toBeNull()
  })
})

describe('withFamilyTag', () => {
  it('remplace l’étiquette de la même famille et garde les autres', () => {
    const r = withFamilyTag(q(['cours 1', 'papier-facile', 'examen-mi']), 'papier-adapter')
    expect(r.tags).toEqual(['cours 1', 'examen-mi', 'papier-adapter'])
  })
  it('retire toutes les étiquettes de la famille s’il y en a plusieurs', () => {
    expect(withFamilyTag(q(['papier-a', 'Papier-b']), 'papier-c').tags).toEqual(['papier-c'])
  })
  it('ajoute l’étiquette et marque la question comme étiquetée', () => {
    const r = withFamilyTag(q(), 'papier-facile')
    expect(r.tags).toEqual(['papier-facile'])
    expect(r.hasTags).toBe(true)
  })
  it('rend la question inchangée si l’étiquette n’a pas de famille', () => {
    const base = q(['a-b'])
    expect(withFamilyTag(base, 'sansfamille')).toBe(base)
  })
  it('ne modifie pas la question d’origine', () => {
    const base = q(['papier-a'])
    withFamilyTag(base, 'papier-b')
    expect(base.tags).toEqual(['papier-a'])
  })
})
