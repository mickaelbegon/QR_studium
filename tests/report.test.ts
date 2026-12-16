import { describe, expect, it } from 'vitest'
import { type Question, type Review, emptyReview, newQuestion, qName, setText } from '../src/model'
import { applyReport, backupNotes, correctedCategory, exportReport, originId, parseReport, pertinenceOf, reviewIndex, sameTags, syncTags } from '../src/report'

/** Question comme à la sortie d'un import XML : sans statut. */
function q(name: string, tags: string[] = [], meta: Partial<Question['meta']> = {}): Question {
  const x = newQuestion('multichoice', '', 1)
  setText(x, 'name', { text: name, files: [] })
  return { ...x, tags, meta: { ...x.meta, status: '', ...meta } }
}
const review = (r: Partial<Review> = {}): Review => ({ ...emptyReview(), ...r })
const entry = (id: number, e: Record<string, unknown> = {}) => ({ id_moodle_origine: id, pertinence: 'Haute', statut: 'Garder', theme: 'T', probleme: null, correction_proposee: null, ...e })

describe('parseReport', () => {
  it('accepte un rapport minimal et garde les clés inconnues', () => {
    const r = parseReport('{"questions": [], "autre": {"x": 1}}', 'r.json')
    expect(r.name).toBe('r.json')
    expect(r.data.autre).toEqual({ x: 1 })
    expect(typeof r.imported).toBe('number')
  })

  it.each([
    ['pas du JSON', /r\.json.*JSON valide/],
    ['null', /r\.json.*rapport reconnu/],
    ['[]', /rapport reconnu/],
    ['{"questions": {}}', /rapport reconnu/],
    ['"texte"', /rapport reconnu/],
  ])('refuse %s', (json, msg) => {
    expect(() => parseReport(json, 'r.json')).toThrow(msg)
  })
})

describe('originId', () => {
  it('lit l’étiquette id-origine-<n>, espaces tolérés, première trouvée', () => {
    expect(originId(q('a', ['x', ' id-origine-12 ', 'id-origine-13']))).toBe(12)
    expect(originId(q('a', ['id-origine-007']))).toBe(7)
  })

  it.each([[['id-origine-']], [['id-origine-12a']], [['xid-origine-12']], [['origine-12']], [[]]])('rien pour %j', (tags) => {
    expect(originId(q('a', tags))).toBeNull()
  })
})

describe('reviewIndex', () => {
  it('convertit les valeurs nulles en chaînes vides et rattache les clés discutables', () => {
    const idx = reviewIndex({ questions: [{ id_moodle_origine: 3, pertinence: null, statut: null }], cles_discutables: [{ id: 3, probleme: 'deux clés' }] })
    expect(idx.get(3)).toEqual({ origine: 3, pertinence: '', direction: '', theme: '', probleme: '', correction: '', cle: 'deux clés', doublons: [] })
  })
})

describe('applyReport', () => {
  const data = { questions: [entry(1, { etat_application: 'validee', note_privee: 'vue' }), entry(2, { etat_application: 'inventé' })] }

  it('ne renvoie que les questions rattachées', () => {
    const qs = [q('a', ['id-origine-1']), q('b'), q('c', ['id-origine-99'])]
    expect(applyReport(qs, data).map(qName)).toEqual(['a'])
  })

  it('reprend statut et note privée seulement s’ils sont vides ici', () => {
    const [fresh] = applyReport([q('a', ['id-origine-1'])], data)
    expect(fresh.meta).toMatchObject({ status: 'validee', note: 'vue' })
    const [kept] = applyReport([q('a', ['id-origine-1'], { status: 'a_reviser', note: 'mienne' })], data)
    expect(kept.meta).toMatchObject({ status: 'a_reviser', note: 'mienne' })
    expect(kept.meta.review?.pertinence).toBe('Haute')
  })

  it('ignore un état inconnu', () => {
    const [x] = applyReport([q('b', ['id-origine-2'])], data)
    expect(x.meta.status).toBe('')
  })

  it('ne remplace jamais une note modifiée dans l’application', () => {
    const mine = review({ origine: 1, direction: 'Améliorer', edited: true })
    expect(applyReport([q('a', ['id-origine-1'], { review: mine })], data)).toEqual([])
  })

  it('ne modifie pas les questions reçues', () => {
    const x = q('a', ['id-origine-1'])
    applyReport([x], data)
    expect(x.meta.review).toBeUndefined()
    expect(x.meta.status).toBe('')
  })

  describe('autres_questions (sans identifiant d’origine)', () => {
    it('ignore une question qui porte un identifiant d’origine', () => {
      const d = { questions: [], autres_questions: [{ nom: 'a', note_privee: 'x' }] }
      expect(applyReport([q('a', ['id-origine-5'])], d)).toEqual([])
    })

    it('n’inclut pas une question que rien ne change', () => {
      const d = { questions: [], autres_questions: [{ nom: 'a', note_privee: 'x', etat_application: 'validee' }] }
      expect(applyReport([q('a', [], { note: 'déjà', status: 'brouillon' })], d)).toEqual([])
    })

    it('garde une note de révision modifiée ici, mais reprend la note privée', () => {
      const mine = review({ direction: 'Garder', edited: true })
      const d = { questions: [], autres_questions: [{ nom: ' a ', note_privee: 'nouvelle', note_de_revision: { direction: 'Retirer' } }] }
      const [x] = applyReport([q('a', [], { review: mine })], d)
      expect(x.meta.review).toBe(mine)
      expect(x.meta.note).toBe('nouvelle')
    })

    it('tolère une liste absente ou mal formée', () => {
      expect(applyReport([q('a')], { questions: [], autres_questions: 'x' })).toEqual([])
    })
  })
})

describe('exportReport', () => {
  const report = (extra: Record<string, unknown> = {}) =>
    parseReport(JSON.stringify({ meta: { cours: 'K' }, questions: [entry(1), entry(2, { theme: 'U', pertinence: 'Faible' })], ...extra }), 'r.json')

  it('laisse intactes les entrées sans question ou sans note', () => {
    const r = report()
    const out = JSON.parse(exportReport(r, [q('a', ['id-origine-1'])]))
    expect(out.questions).toEqual(r.data.questions)
    expect(out.meta).toEqual({ cours: 'K' })
  })

  it('retrouve une question par l’origine de sa note, même sans étiquette', () => {
    const x = q('a', [], { review: review({ origine: 2, direction: 'Retirer', pertinence: 'Faible' }), status: 'a_reviser' })
    const out = JSON.parse(exportReport(report(), [x]))
    expect(out.questions[1]).toMatchObject({ id_moodle_origine: 2, statut: 'Retirer', etat_application: 'a_reviser', note_privee: null, theme: 'U' })
  })

  it('n’ajoute ni a_corriger_avant_usage ni repartition absents du rapport d’origine, mais garde les clés inconnues', () => {
    const out = JSON.parse(exportReport(report({ lacunes: [{ theme: 'L' }], perso: 1 }), []))
    expect('a_corriger_avant_usage' in out).toBe(false)
    expect('repartition' in out.meta).toBe(false)
    expect(out.lacunes).toEqual([{ theme: 'L' }])
    expect(out.perso).toBe(1)
  })

  it('recalcule la répartition, y compris pour un thème nouveau', () => {
    const r = report({ meta: { repartition: { T: { Haute: 5, Moyenne: 5, Faible: 5 } } } })
    const out = JSON.parse(exportReport(r, []))
    expect(out.meta.repartition).toEqual({ T: { Haute: 1, Moyenne: 0, Faible: 0 }, U: { Haute: 0, Moyenne: 0, Faible: 1 } })
  })

  it('remplace cles_discutables par les clés notées dans l’application', () => {
    const r = report({ cles_discutables: [{ id: 1, probleme: 'ancienne' }] })
    const a = q('a', ['id-origine-1'], { review: review({ origine: 1, cle: 'nouvelle' }) })
    const b = q('b', [], { review: review({ cle: 'sans origine' }) })
    expect(JSON.parse(exportReport(r, [a, b])).cles_discutables).toEqual([{ id: 1, probleme: 'nouvelle' }])
  })
})

describe('backupNotes', () => {
  it('sans rapport : examens, notes hors rapport et difficulté/temps', () => {
    const withOrigin = q('o', ['id-origine-4'], { note: 'n', difficulty: 3 })
    const plainQ = q('p', [], { minutes: 2 })
    const removed = q('r', [], { review: review({ removed: true }) })
    const noted = q('s', [], { status: 'validee' })
    const out = JSON.parse(backupNotes(undefined, [withOrigin, plainQ, removed, noted], [{ name: 'Final', items: [withOrigin.id, 'disparue', plainQ.id] }], qName))
    expect(out.questions).toEqual([])
    expect(out.examens).toEqual([{ nom: 'Final', questions: [{ nom: 'o', id_origine: 4 }, { nom: 'p', id_origine: null }] }])
    // Les questions avec origine passent par le rapport ; une note supprimée seule n'est pas sauvegardée.
    expect(out.autres_questions.map((x: { nom: string }) => x.nom)).toEqual(['s'])
    expect(out.difficulte_temps).toEqual([
      { cle: '4', difficulte: 3, temps_min: null },
      { cle: 'T:p', difficulte: null, temps_min: 2 },
    ])
  })

  it('avec rapport : reprend le rapport à jour', () => {
    const r = parseReport(JSON.stringify({ questions: [entry(4)] }), 'r.json')
    const x = q('o', ['id-origine-4'], { review: review({ origine: 4, direction: 'Retirer' }) })
    const out = JSON.parse(backupNotes(r, [x], [], qName))
    expect(out.questions[0].statut).toBe('Retirer')
    expect(out.examens).toEqual([])
  })

  it('se relit : les notes hors rapport reviennent sur une banque vierge', () => {
    const x = q('Titre unique', [], { note: 'privée', status: 'a_reviser', review: review({ probleme: 'flou' }) })
    const data = parseReport(backupNotes(undefined, [x], [], qName), 'notes.json').data
    const [back] = applyReport([q('Titre unique')], data)
    expect(back.meta).toMatchObject({ note: 'privée', status: 'a_reviser' })
    expect(back.meta.review?.probleme).toBe('flou')
  })
})

describe('étiquettes qui suivent la note', () => {
  it('syncTags met en minuscules et remplace les espaces', () => {
    expect(syncTags(['statut-x', 'pertinence-y'], review({ direction: 'Corriger avant usage', pertinence: 'Très  Haute' }))).toEqual(['pertinence-très-haute', 'statut-corriger-avant-usage'])
  })

  it('syncTags sans note retire les étiquettes de convention', () => {
    expect(syncTags(['a', 'statut-garder', 'pertinence-haute'], undefined)).toEqual(['a'])
  })

  it('sameTags ne dépend pas de l’ordre', () => {
    expect(sameTags(['a', 'b'], ['b', 'a'])).toBe(true)
    expect(sameTags(['a'], ['a', 'b'])).toBe(false)
    expect(sameTags(['a', 'b'], ['a', 'c'])).toBe(false)
    expect(sameTags([], [])).toBe(true)
  })

  // Régression : la comparaison ne se faisait que dans un sens, un doublon masquait une étiquette manquante.
  it('sameTags avec étiquettes en double', () => {
    expect(sameTags(['a', 'a'], ['a', 'b'])).toBe(false)
  })

  it('pertinenceOf : étiquette vide ignorée, note prioritaire', () => {
    expect(pertinenceOf({ tags: ['pertinence-'], meta: {} })).toBe('')
    expect(pertinenceOf({ tags: ['x', 'pertinence-faible'], meta: { review: review() } })).toBe('Faible')
  })
})

describe('correctedCategory', () => {
  it('hors d’un dossier « à corriger », ou sans niveau, rien', () => {
    expect(correctedCategory('Sans niveau', 'Haute', [])).toBeNull()
    expect(correctedCategory('$course$/top/A/Corrigées/B', 'Haute', [])).toBeNull()
  })

  it('accepte trait d’union et majuscules', () => {
    expect(correctedCategory('$course$/top/A/0 - À CORRIGER', 'Haute', ['$course$/top/A'])).toBe('$course$/top/A')
  })

  it('aucun dossier de la pertinence voulue nulle part : rien', () => {
    const cats = ['$course$/top/A/0 – À corriger', '$course$/top/A/1 – Pertinence haute']
    expect(correctedCategory(cats[0], 'Faible', cats)).toBeNull()
  })
})
