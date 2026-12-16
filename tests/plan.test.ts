// Rapprochement d'un fichier avec la banque (src/plan.ts) : fonctions pures, sans stockage ni React.
import { describe, expect, it } from 'vitest'
import { levelOf } from '../src/levels'
import { type Question, qName } from '../src/model'
import { parseMoodleXml } from '../src/moodleXml'
import { entryFinder, examItems, matchKey, planContent, planLevels, planTags, planTitles, scoreChanges } from '../src/plan'
import { questionXml, quiz, tagsXml } from './helpers/xml'

/** Question à choix multiple ; `tags` permet de lui donner un identifiant d'origine. */
const mc = (name: string, text = 'a', tags: string[] = [], type = 'multichoice') => questionXml(type, name, `<answer fraction="100" format="html"><text>${text}</text></answer>` + (tags.length ? tagsXml(...tags) : ''))
const read = (...xml: string[]): Question[] => parseMoodleXml(quiz(...xml), 'test.xml').questions
const names = (qs: Question[]) => qs.map(qName)

describe('matchKey', () => {
  it('identifiant d’origine d’abord, sinon type et nom', () => {
    const [a, b, c, d] = read(mc('Q', 'a', ['id-origine-7']), mc('Autre nom', 'b', ['id-origine-7']), mc('Q'), mc('Q', 'a', [], 'shortanswer'))
    expect(matchKey(a)).toBe(matchKey(b))
    expect(matchKey(a)).not.toBe(matchKey(c))
    expect(matchKey(c)).not.toBe(matchKey(d))
  })
})

describe('planContent', () => {
  it('remplace le contenu des questions reconnues en gardant identité, catégorie, étiquettes et métadonnées', () => {
    const bank = read(mc('Q1', 'a', ['id-origine-1', 'perso']), mc('Q2'), mc('Q3'))
    bank[0].category = '$course$/top/A'
    bank[0].meta.note = 'note privée'
    const incoming = read(mc('Q1 renommée', 'corrigé', ['id-origine-1']), mc('Q2'), mc('Inconnue'))
    const files = new Map([['h', 'data']])
    const plan = planContent(bank, incoming, files)
    expect(plan).toMatchObject({ same: 1, unknown: 1 })
    expect(plan.files).toBe(files)
    expect(plan.updates).toHaveLength(1)
    const u = plan.updates[0]
    expect(u).toMatchObject({ id: bank[0].id, category: '$course$/top/A', tags: ['id-origine-1', 'perso'] })
    expect(u.meta).toBe(bank[0].meta)
    expect(qName(u)).toBe('Q1 renommée')
    expect(u.answers[0].rt.text).toBe('corrigé')
  })

  it('une différence d’étiquettes ou de catégorie seule n’est pas un changement de contenu', () => {
    const bank = read(mc('Q', 'a', ['x']))
    const incoming = read(mc('Q', 'a', ['y', 'z']))
    incoming[0].category = '$course$/top/Ailleurs'
    expect(planContent(bank, incoming, new Map())).toMatchObject({ updates: [], same: 1, unknown: 0 })
  })

  it('clé ambiguë dans la banque : on n’y touche pas ; doublon dans le fichier : seul le premier compte', () => {
    const bank = read(mc('Double'), mc('Double', 'b'), mc('Seule'))
    const plan = planContent(bank, read(mc('Double', 'c'), mc('Seule', 'x'), mc('Seule', 'y')), new Map())
    expect(plan).toMatchObject({ same: 0, unknown: 2 })
    expect(plan.updates.map((q) => q.answers[0].rt.text)).toEqual(['x'])
  })
})

describe('planTitles', () => {
  it('ne touche que les questions qui ont un identifiant d’origine connu de la table', () => {
    const bank = read(mc('Ancien', 'a', ['id-origine-1']), mc('Pareil', 'a', ['id-origine-2']), mc('Sans identifiant'), mc('Hors table', 'a', ['id-origine-9']))
    const plan = planTitles(bank, new Map([[1, 'Nouveau'], [2, 'Pareil'], [3, 'Absente de la banque']]))
    expect(names(plan.updates)).toEqual(['Nouveau'])
    expect(plan).toMatchObject({ same: 1, unknown: 1 })
    // La banque n'est pas modifiée : le plan travaille sur une copie.
    expect(qName(bank[0])).toBe('Ancien')
    expect(plan.updates[0].id).toBe(bank[0].id)
  })
})

describe('entryFinder', () => {
  const entries = [
    { origine: 1, titre: '', v: 'par identifiant' },
    { origine: null, titre: ' Titre ', v: 'par titre' },
    { origine: null, titre: 'Doublon', v: 'premier' },
    { origine: null, titre: 'Doublon', v: 'dernier' },
  ]
  const find = entryFinder(entries)

  it('identifiant d’origine d’abord, titre (sans espaces autour) à défaut, dernière entrée en cas de doublon', () => {
    const [a, b, c, d, e] = read(mc('Peu importe', 'a', ['id-origine-1']), mc('Titre'), mc('Doublon'), mc('Inconnue'), mc('Titre', 'a', ['id-origine-5']))
    expect(find(a)?.v).toBe('par identifiant')
    expect(find(b)?.v).toBe('par titre')
    expect(find(c)?.v).toBe('dernier')
    expect(find(d)).toBeUndefined()
    // Une question dont l'identifiant n'est pas dans le fichier reste trouvable par son titre.
    expect(find(e)?.v).toBe('par titre')
  })
})

describe('planLevels et planTags', () => {
  it('planLevels : pose l’étiquette de niveau, compte les questions déjà au bon niveau et les entrées sans question', () => {
    const bank = read(mc('A', 'a', ['id-origine-1']), mc('B', 'a', ['niveau-sait']), mc('C'))
    const plan = planLevels(bank, [
      { origine: 1, titre: '', level: 'applique' },
      { origine: null, titre: 'B', level: 'sait' },
      { origine: 42, titre: '', level: 'analyse' },
    ])
    expect(plan).toMatchObject({ same: 1, unknown: 1 })
    expect(plan.updates.map((q) => [qName(q), levelOf(q)])).toEqual([['A', 'applique']])
    expect(levelOf(bank[0])).toBe('')
  })

  it('planTags : remplace l’étiquette de la même famille, sans tenir compte de la casse pour « déjà présente »', () => {
    const bank = read(mc('A', 'a', ['theme-ancien', 'autre']), mc('B', 'a', ['Theme-Nouveau']), mc('C'))
    const plan = planTags(bank, [
      { origine: null, titre: 'A', tag: 'theme-nouveau' },
      { origine: null, titre: 'B', tag: 'theme-nouveau' },
      { origine: null, titre: 'Z', tag: 'theme-nouveau' },
    ])
    expect(plan).toMatchObject({ same: 1, unknown: 1 })
    expect(plan.updates.map((q) => [qName(q), q.tags])).toEqual([['A', ['autre', 'theme-nouveau']]])
  })
})

describe('scoreChanges', () => {
  it('ne rend que les questions dont une valeur change ; une absence n’efface rien', () => {
    const bank = read(mc('A', 'a', ['id-origine-1']), mc('B'), mc('C'))
    bank[0].meta.difficulty = 2
    bank[0].meta.minutes = 3
    bank[1].meta.difficulty = 4
    const changed = scoreChanges(bank, [
      { origine: 1, titre: '', difficulty: undefined, minutes: 5 },
      { origine: null, titre: 'B', difficulty: 4, minutes: undefined },
      { origine: null, titre: 'Inconnue', difficulty: 1, minutes: 1 },
    ])
    expect(changed.map((q) => [qName(q), q.meta.difficulty, q.meta.minutes])).toEqual([['A', 2, 5]])
    expect(bank[0].meta.minutes).toBe(3)
  })
})

describe('examItems', () => {
  it('identifiant d’origine (note de révision, sinon étiquette), à défaut titre exact ; les absentes sont omises', () => {
    const bank = read(mc('A', 'a', ['id-origine-1']), mc('B'), mc('C'))
    bank[2].meta.review = { origine: 3, pertinence: '', direction: '', theme: '', probleme: '', correction: '', cle: '', doublons: [] }
    const ids = examItems(bank, [
      { nom: 'C renommée depuis', id_origine: 3 },
      { nom: 'B', id_origine: null },
      { nom: 'Disparue', id_origine: 99 },
      { nom: 'A', id_origine: 99 },
      { nom: 'ancien nom de A', id_origine: 1 },
    ])
    expect(ids).toEqual([bank[2].id, bank[1].id, bank[0].id, bank[0].id])
  })
})
