// Hook useBank : la base IndexedDB est remplacée par un magasin en mémoire.
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Category, Exam, Question, Version } from '../src/model'
import { emptyReview, getProp, getText, qName } from '../src/model'
import { parseMoodleXml } from '../src/moodleXml'
import type { Report } from '../src/report'
import { type Bank, useBank } from '../src/store'
import { OTHER, PNG, categoryBlock, questionXml, quiz, tagsXml } from './helpers/xml'

const mem = vi.hoisted(() => ({
  questions: new Map<string, unknown>(),
  categories: new Map<string, unknown>(),
  files: new Map<string, unknown>(),
  exams: new Map<string, unknown>(),
  reports: new Map<string, unknown>(),
  versions: [] as unknown[],
}))

vi.mock('../src/db', () => {
  const clone = <T,>(x: T): T => structuredClone(x)
  const put = (m: Map<string, unknown>, key: string) => async (items: Record<string, unknown>[]) => {
    for (const i of items) m.set(i[key] as string, clone(i))
  }
  return {
    loadQuestions: async () => [...mem.questions.values()].map(clone),
    loadCategories: async () => [...mem.categories.values()].map(clone),
    loadFiles: async () => [...mem.files.values()].map(clone),
    loadExams: async () => [...mem.exams.values()].map(clone),
    loadReports: async () => [...mem.reports.values()].map(clone),
    putReport: async (r: Report) => void mem.reports.set(r.name, clone(r)),
    deleteReport: async (n: string) => void mem.reports.delete(n),
    putQuestions: put(mem.questions, 'id'),
    deleteQuestions: async (ids: string[]) => ids.forEach((id) => mem.questions.delete(id)),
    putCategories: put(mem.categories, 'path'),
    replaceCategories: async (cs: Category[]) => {
      mem.categories.clear()
      for (const c of cs) mem.categories.set(c.path, clone(c))
    },
    putFiles: put(mem.files, 'hash'),
    putExam: async (e: Exam) => void mem.exams.set(e.id, clone(e)),
    deleteExam: async (id: string) => void mem.exams.delete(id),
    addVersion: async (v: Version) => void mem.versions.push(clone({ ...v, vid: mem.versions.length + 1 })),
    getVersions: async (qid: string) => (mem.versions as Version[]).filter((v) => v.qid === qid),
    clearAll: async () => {
      for (const m of [mem.questions, mem.categories, mem.files, mem.exams, mem.reports]) m.clear()
      mem.versions.length = 0
    },
  }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let bank: Bank
let root: Root | null = null
function Probe() {
  bank = useBank()
  return null
}

async function mount(): Promise<Bank> {
  root = createRoot(document.createElement('div'))
  await act(async () => root!.render(<Probe />))
  for (let i = 0; i < 20 && !bank.loaded; i++) await act(() => new Promise((r) => setTimeout(r, 0)))
  expect(bank.loaded).toBe(true)
  return bank
}

/** Appelle une action du hook et laisse React relancer le rendu (le hook lit l'état via une ref). */
async function call<T>(fn: (b: Bank) => T | Promise<T>): Promise<T> {
  let out!: T
  await act(async () => {
    out = await fn(bank)
  })
  return out
}

const file = (xml: string, name = 'banque.xml') => new File([xml], name, { type: 'text/xml' })
const stored = () => [...mem.questions.values()] as Question[]
const byName = (name: string) => bank.questions.find((q) => qName(q) === name)!

/** Écrit des questions dans la base avant le montage du hook. */
function seed(xml: string, fill: (qs: Question[]) => void = () => {}) {
  const parsed = parseMoodleXml(xml, 'seed.xml')
  parsed.questions.forEach((q, i) => (q.meta.order = i + 1))
  fill(parsed.questions)
  for (const q of parsed.questions) mem.questions.set(q.id, q)
  for (const c of parsed.categories) mem.categories.set(c.path, c)
  return parsed.questions
}

const mc = (name: string, answer = 'a', tags: string[] = []) =>
  questionXml('multichoice', name, `<answer fraction="100" format="html"><text>${answer}</text></answer><answer fraction="0" format="html"><text>b</text></answer>${tags.length ? tagsXml(...tags) : ''}`)

beforeEach(() => {
  for (const m of [mem.questions, mem.categories, mem.files, mem.exams, mem.reports]) m.clear()
  mem.versions.length = 0
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
})

describe('chargement', () => {
  it('trie les questions par ordre et les examens par date de création', async () => {
    const qs = seed(quiz(mc('A'), mc('B'), mc('C')), (qs) => ((qs[0].meta.order = 3), (qs[1].meta.order = 1), (qs[2].meta.order = 2)))
    mem.exams.set('e2', { id: 'e2', name: 'Final', items: [], created: 20 })
    mem.exams.set('e1', { id: 'e1', name: 'Intra', items: [qs[0].id], created: 10 })
    await mount()
    expect(bank.questions.map(qName)).toEqual(['B', 'C', 'A'])
    expect(bank.exams.map((e) => e.name)).toEqual(['Intra', 'Final'])
    expect(bank.nextOrder()).toBe(4)
  })
})

describe('importXml', () => {
  it('ajoute questions, catégories et fichiers, en continuant la numérotation', async () => {
    seed(quiz(mc('Existante')))
    await mount()
    const xml = quiz(
      categoryBlock('$course$/top/A'),
      mc('Q1').replace('</text></questiontext>', `</text><file name="i.png" path="/" encoding="base64">${PNG}</file></questiontext>`),
      categoryBlock('$course$/top/B'),
      mc('Q2'),
    )
    const res = await call((b) => b.importXml([file(xml)]))
    expect(res).toEqual({ added: 2, skipped: 0 })
    expect(bank.questions.map(qName)).toEqual(['Existante', 'Q1', 'Q2'])
    expect(bank.questions.map((q) => q.meta.order)).toEqual([1, 2, 3])
    expect(bank.categories.map((c) => c.path)).toEqual(['$course$/top/A', '$course$/top/B'])
    expect(stored()).toHaveLength(3)
    expect(mem.categories.size).toBe(2)
    expect([...mem.files.values()]).toEqual([{ hash: getText(byName('Q1'), 'questiontext')!.files[0].hash, data: PNG }])
  })

  it('ignore les doublons exacts : déjà dans la banque, répétés dans le fichier ou entre fichiers', async () => {
    await mount()
    const xml = quiz(categoryBlock('$course$/top/A'), mc('Q1'), mc('Q1'), mc('Q2'))
    expect(await call((b) => b.importXml([file(xml), file(xml, 'copie.xml')]))).toEqual({ added: 2, skipped: 4 })
    expect(await call((b) => b.importXml([file(xml)]))).toEqual({ added: 0, skipped: 3 })
    expect(bank.questions).toHaveLength(2)
  })

  it('n’ignore pas une question identique rangée ailleurs, ou qui diffère par une étiquette', async () => {
    await mount()
    await call((b) => b.importXml([file(quiz(categoryBlock('$course$/top/A'), mc('Q')))]))
    const res = await call((b) => b.importXml([file(quiz(categoryBlock('$course$/top/B'), mc('Q'), categoryBlock('$course$/top/A'), mc('Q', 'a', ['x'])))]))
    expect(res).toEqual({ added: 2, skipped: 0 })
  })

  it('n’ajoute pas deux fois une catégorie déjà connue', async () => {
    seed(quiz(categoryBlock('$course$/top/A'), mc('Q0')))
    await mount()
    await call((b) => b.importXml([file(quiz(categoryBlock('$course$/top/A'), mc('Q1')))]))
    expect(bank.categories.map((c) => c.path)).toEqual(['$course$/top/A'])
  })

  it('applique aux nouvelles questions les rapports déjà importés', async () => {
    mem.reports.set('r.json', { name: 'r.json', imported: 1, data: { questions: [{ id_moodle_origine: 7, pertinence: 'Haute', statut: 'Garder' }] } })
    await mount()
    await call((b) => b.importXml([file(quiz(mc('Q', 'a', ['id-origine-7']), mc('R')))]))
    expect(byName('Q').meta.review).toMatchObject({ origine: 7, pertinence: 'Haute', direction: 'Garder' })
    expect(byName('R').meta.review).toBeUndefined()
    expect(stored().find((q) => qName(q) === 'Q')!.meta.review?.origine).toBe(7)
  })

  it('un fichier invalide lève une erreur et n’écrit rien', async () => {
    await mount()
    await expect(call((b) => b.importXml([file('<pas du xml', 'x.xml')]))).rejects.toThrow(/x\.xml/)
    expect(stored()).toEqual([])
  })
})

describe('mise à jour depuis un fichier corrigé (planUpdate / applyUpdate)', () => {
  const bankXml = quiz(categoryBlock('$course$/top/A'), mc('Par origine', 'ancienne', ['id-origine-5', 'pertinence-haute']), mc('Par nom', 'ancienne'), mc('Inchangée'), mc('Double'), mc('Double', 'autre'))

  async function setup() {
    seed(bankXml, (qs) => {
      qs[0].meta.note = 'note privée'
      qs[0].meta.status = 'validee'
    })
    return mount()
  }

  it('reconnaît par identifiant d’origine, sinon par type et nom ; rien n’est écrit avant applyUpdate', async () => {
    await setup()
    const before = structuredClone(stored())
    const corrected = quiz(
      categoryBlock('$course$/top/Ailleurs'),
      mc('Titre changé', 'nouvelle', ['id-origine-5']),
      mc('Par nom', 'nouvelle'),
      mc('Inchangée'),
      mc('Double', 'x'),
      mc('Inconnue'),
      questionXml('truefalse', 'Par nom'),
    )
    const plan = await call((b) => b.planUpdate(file(corrected)))
    expect(plan.updates.map(qName)).toEqual(['Titre changé', 'Par nom'])
    expect(plan.same).toBe(1)
    // Double (ambiguë dans la banque), Inconnue, et « Par nom » d'un autre type.
    expect(plan.unknown).toBe(3)
    expect(stored()).toEqual(before)
    expect(mem.versions).toEqual([])
  })

  it('garde id, catégorie, étiquettes et métadonnées de la banque', async () => {
    await setup()
    const orig = byName('Par origine')
    const plan = await call((b) => b.planUpdate(file(quiz(categoryBlock('$course$/top/Ailleurs'), mc('Par origine', 'nouvelle', ['id-origine-5'])))))
    const [u] = plan.updates
    expect(u.id).toBe(orig.id)
    expect(u.category).toBe('$course$/top/A')
    expect(u.tags).toEqual(['id-origine-5', 'pertinence-haute'])
    expect(u.meta).toEqual(orig.meta)
    expect(u.answers[0].rt.text).toBe('nouvelle')
  })

  it('une différence d’étiquettes ou de catégorie seule ne compte pas comme une modification', async () => {
    await setup()
    const plan = await call((b) => b.planUpdate(file(quiz(categoryBlock('$course$/top/Z'), mc('Inchangée', 'a', ['nouvelle'])))))
    expect([plan.updates.length, plan.same, plan.unknown]).toEqual([0, 1, 0])
  })

  it('une clé répétée dans le fichier n’est appliquée qu’une fois', async () => {
    await setup()
    const plan = await call((b) => b.planUpdate(file(quiz(mc('Par nom', 'v1'), mc('Par nom', 'v2')))))
    expect(plan.updates.map((q) => q.answers[0].rt.text)).toEqual(['v1'])
    expect(plan.unknown).toBe(1)
  })

  it('applyUpdate archive la version remplacée et enregistre la nouvelle', async () => {
    await setup()
    const orig = byName('Par nom')
    const plan = await call((b) => b.planUpdate(file(quiz(mc('Par nom', 'nouvelle')).replace('</text></questiontext>', `</text><file name="n.png" path="/" encoding="base64">${OTHER}</file></questiontext>`))))
    const n = await call((b) => b.applyUpdate(plan, 'Correction importée'))
    expect(n).toBe(1)
    expect(mem.versions).toHaveLength(1)
    const v = mem.versions[0] as Version
    expect(v).toMatchObject({ qid: orig.id, note: 'Correction importée', date: orig.meta.modified })
    expect(v.snapshot.answers[0].rt.text).toBe('ancienne')
    const now = byName('Par nom')
    expect(now.answers[0].rt.text).toBe('nouvelle')
    expect(now.meta.modified).toBeGreaterThanOrEqual(orig.meta.modified)
    expect(mem.questions.get(orig.id)).toEqual(now)
    expect([...mem.files.values()].some((f) => (f as { data: string }).data === OTHER)).toBe(true)
    // Ordre de la banque inchangé.
    expect(bank.questions.map(qName)).toEqual(['Par origine', 'Par nom', 'Inchangée', 'Double', 'Double'])
  })
})

describe('saveQuestion et historique', () => {
  it('archive l’état précédent avec la note, et met à jour la date de modification', async () => {
    const [q] = seed(quiz(mc('Q')), (qs) => (qs[0].meta.modified = 1000))
    await mount()
    const edited = structuredClone(bank.questions[0])
    edited.answers[0].rt.text = 'modifiée'
    const next = await call((b) => b.saveQuestion(edited, 'retouche'))
    expect(next.meta.modified).toBeGreaterThan(1000)
    expect(mem.versions).toEqual([expect.objectContaining({ qid: q.id, date: 1000, note: 'retouche' })])
    expect((mem.versions[0] as Version).snapshot.answers[0].rt.text).toBe('a')
    expect(bank.questions[0].answers[0].rt.text).toBe('modifiée')
    expect(mem.questions.get(q.id)).toEqual(next)
  })

  it('une nouvelle question est ajoutée sans historique, et sa catégorie créée', async () => {
    seed(quiz(categoryBlock('$course$/top/A'), mc('Q')))
    await mount()
    const fresh = { ...structuredClone(bank.questions[0]), id: 'neuve', category: '$course$/top/Neuve' }
    await call((b) => b.saveQuestion(fresh))
    expect(mem.versions).toEqual([])
    expect(bank.questions.map((q) => q.id)).toContain('neuve')
    expect(bank.categories.map((c) => c.path)).toEqual(['$course$/top/A', '$course$/top/Neuve'])
    expect(mem.categories.has('$course$/top/Neuve')).toBe(true)
  })

  it('deux enregistrements successifs donnent deux versions', async () => {
    seed(quiz(mc('Q')))
    await mount()
    for (const t of ['v2', 'v3']) {
      const e = structuredClone(bank.questions[0])
      e.answers[0].rt.text = t
      await call((b) => b.saveQuestion(e))
    }
    expect((mem.versions as Version[]).map((v) => v.snapshot.answers[0].rt.text)).toEqual(['a', 'v2'])
  })
})

describe('métadonnées', () => {
  it('saveMeta remplace toutes les métadonnées, sans historique', async () => {
    const [q] = seed(quiz(mc('Q')), (qs) => (qs[0].meta.note = 'x'))
    await mount()
    const meta = { ...bank.questions[0].meta, note: '', status: 'validee' as const, difficulty: 2 }
    await call((b) => b.saveMeta(q.id, meta))
    expect(bank.questions[0].meta).toEqual(meta)
    expect((mem.questions.get(q.id) as Question).meta).toEqual(meta)
    expect(mem.versions).toEqual([])
  })

  it('updateMeta fusionne ; un identifiant inconnu ne fait rien', async () => {
    const [q] = seed(quiz(mc('Q')), (qs) => (qs[0].meta.note = 'garde'))
    await mount()
    await call((b) => b.updateMeta(q.id, { status: 'a_reviser' }))
    expect(bank.questions[0].meta).toMatchObject({ status: 'a_reviser', note: 'garde' })
    await call((b) => b.updateMeta('inconnu', { note: 'x' }))
    await call((b) => b.saveMeta('inconnu', bank.questions[0].meta))
    expect(stored()).toHaveLength(1)
    expect(mem.versions).toEqual([])
  })
})

describe('duplicate', () => {
  it('copie profonde : nouveaux identifiants, titre « (variante) », idnumber vidé, brouillon en fin de liste', async () => {
    const [q] = seed(quiz(questionXml('matching', 'Q', `<idnumber>ID-1</idnumber><subquestion format="html"><text>s</text><answer><text>x</text></answer></subquestion><answer fraction="0"><text>r</text></answer>`)), (qs) => (qs[0].meta.status = 'validee'))
    await mount()
    const copy = (await call((b) => b.duplicate(q.id)))!
    expect(copy.id).not.toBe(q.id)
    expect(qName(copy)).toBe('Q (variante)')
    expect(getProp(copy, 'idnumber')).toBe('')
    expect(copy.meta).toMatchObject({ status: 'brouillon', order: 2 })
    expect(copy.subquestions[0].k).not.toBe(q.subquestions[0].k)
    expect(copy.answers[0].k).not.toBe(q.answers[0].k)
    // L'original n'est pas touché.
    copy.subquestions[0].answer = 'changé'
    expect(byName('Q').subquestions[0].answer).toBe('x')
    expect(getProp(byName('Q'), 'idnumber')).toBe('ID-1')
    expect(bank.questions).toHaveLength(2)
    expect(await call((b) => b.duplicate('inconnu'))).toBeNull()
  })
})

describe('examens', () => {
  it('restoreExams retrouve les questions par origine (étiquette ou note), sinon par titre', async () => {
    const qs = seed(quiz(mc('A', 'a', ['id-origine-1']), mc('B'), mc('C')), (qs) => (qs[1].meta.review = { ...emptyReview(), origine: 2 }))
    await mount()
    const n = await call((b) =>
      b.restoreExams([
        {
          nom: 'Intra',
          questions: [
            { nom: 'titre différent', id_origine: 1 },
            { nom: 'B', id_origine: 2 },
            { nom: 'C', id_origine: null },
            { nom: 'Disparue', id_origine: 99 },
          ],
        },
        { nom: 'Vide', questions: [] },
      ]),
    )
    expect(n).toBe(2)
    expect(bank.exams.map((e) => [e.name, e.items])).toEqual([
      ['Intra', [qs[0].id, qs[1].id, qs[2].id]],
      ['Vide', []],
    ])
    expect(mem.exams.size).toBe(2)
  })

  it('supprimer une question la retire des examens', async () => {
    const qs = seed(quiz(mc('A'), mc('B')))
    mem.exams.set('e', { id: 'e', name: 'E', items: [qs[0].id, qs[1].id], created: 1 })
    await mount()
    await call((b) => b.removeQuestion(qs[0].id))
    expect(bank.exams[0].items).toEqual([qs[1].id])
    expect((mem.exams.get('e') as Exam).items).toEqual([qs[1].id])
    expect(mem.questions.has(qs[0].id)).toBe(false)
  })

  it('restore remet questions et examens après une suppression groupée', async () => {
    const qs = seed(quiz(mc('A'), mc('B'), mc('C')))
    const exam = { id: 'e', name: 'E', items: qs.map((q) => q.id), created: 1 }
    mem.exams.set('e', exam)
    await mount()
    const gone = bank.questions.slice(0, 2)
    const exams = structuredClone(bank.exams)
    await call((b) => b.removeQuestions(gone.map((q) => q.id)))
    expect(bank.exams[0].items).toEqual([qs[2].id])
    await call((b) => b.restore(gone, exams))
    expect(bank.questions.map(qName)).toEqual(['A', 'B', 'C'])
    expect(bank.exams[0].items).toEqual(exam.items)
    expect((mem.exams.get('e') as Exam).items).toEqual(exam.items)
  })
})

describe('fichiers de niveaux, d’étiquettes et de scores', () => {
  const xml = quiz(mc('A', 'a', ['id-origine-1', 'niveau-sait']), mc('B'), mc('C', 'a', ['id-origine-3']))

  it('planLevels : par origine sinon par titre, et compte inchangées et inconnues', async () => {
    seed(xml)
    await mount()
    const plan = await call((b) =>
      b.planLevels([
        { origine: 1, titre: '', level: 'sait' },
        { origine: null, titre: ' B ', level: 'applique' },
        { origine: 3, titre: '', level: 'analyse' },
        { origine: 42, titre: '', level: 'sait' },
      ]),
    )
    expect(plan.updates.map((q) => [qName(q), q.tags])).toEqual([
      ['B', ['niveau-applique']],
      ['C', ['id-origine-3', 'niveau-analyse']],
    ])
    expect([plan.same, plan.unknown]).toEqual([1, 1])
    expect(stored().find((q) => qName(q) === 'B')!.tags).toEqual([])
  })

  it('planTags : remplace l’étiquette de la même famille, sans tenir compte de la casse', async () => {
    seed(quiz(mc('A', 'a', ['id-origine-1', 'Papier-Facile']), mc('B', 'a', ['papier-facile'])))
    await mount()
    const plan = await call((b) =>
      b.planTags([
        { origine: 1, titre: '', tag: 'papier-facile' },
        { origine: null, titre: 'B', tag: 'papier-difficile' },
      ]),
    )
    expect(plan.same).toBe(1)
    expect(plan.updates.map((q) => q.tags)).toEqual([['papier-difficile']])
    expect(plan.unknown).toBe(0)
  })

  it('planTitles : renomme par origine seulement', async () => {
    seed(xml)
    await mount()
    const plan = await call((b) => b.planTitles(new Map([[1, 'A'], [3, 'C renommée'], [9, 'x']])))
    expect(plan.updates.map(qName)).toEqual(['C renommée'])
    expect([plan.same, plan.unknown]).toEqual([1, 1])
    expect(qName(byName('C'))).toBe('C')
  })

  it('importScores : n’écrase pas une valeur par une absence, et écrit le changement', async () => {
    seed(xml, (qs) => (qs[0].meta.minutes = 4))
    await mount()
    const res = await call((b) =>
      b.importScores([
        { origine: 1, titre: '', difficulty: 2 },
        { origine: null, titre: 'B', difficulty: undefined, minutes: 1.5 },
        { origine: null, titre: 'Inconnue', difficulty: 3 },
      ]),
    )
    expect(res).toEqual({ matched: 2, total: 3 })
    expect(byName('A').meta).toMatchObject({ difficulty: 2, minutes: 4 })
    expect(byName('B').meta).toMatchObject({ minutes: 1.5 })
    expect(stored().find((q) => qName(q) === 'A')!.meta.difficulty).toBe(2)
  })
})

describe('importReport', () => {
  it('rattache les notes et mémorise le rapport', async () => {
    seed(quiz(mc('A', 'a', ['id-origine-1']), mc('B')))
    await mount()
    const json = JSON.stringify({ questions: [{ id_moodle_origine: 1, statut: 'Retirer' }, { id_moodle_origine: 2 }] })
    expect(await call((b) => b.importReport(file(json, 'r.json')))).toEqual({ matched: 1, total: 2 })
    expect(byName('A').meta.review?.direction).toBe('Retirer')
    expect(bank.reports.map((r) => r.name)).toEqual(['r.json'])
    // Réimporté sous le même nom, il remplace le précédent.
    await call((b) => b.importReport(file(json, 'r.json')))
    expect(bank.reports).toHaveLength(1)
  })

  it('un fichier de notes sans analyse ne crée pas de rapport mais applique les notes', async () => {
    seed(quiz(mc('Seule')))
    await mount()
    const json = JSON.stringify({ questions: [], autres_questions: [{ nom: 'Seule', note_privee: 'vue' }] })
    await call((b) => b.importReport(file(json, 'notes.json')))
    expect(bank.reports).toEqual([])
    expect(mem.reports.size).toBe(0)
    expect(byName('Seule').meta.note).toBe('vue')
  })
})

describe('catégories', () => {
  it('renameCategories fusionne deux catégories qui aboutissent au même chemin', async () => {
    seed(quiz(categoryBlock('$course$/top/A'), mc('Q1'), categoryBlock('$course$/top/B'), mc('Q2')))
    await mount()
    const res = await call((b) => b.renameCategories((p) => (p.endsWith('/B') ? '$course$/top/A' : p)))
    expect(res).toEqual({ questions: 1, categories: 0 })
    expect(bank.categories.map((c) => c.path)).toEqual(['$course$/top/A'])
    expect(bank.questions.map((q) => q.category)).toEqual(['$course$/top/A', '$course$/top/A'])
    expect([...mem.categories.keys()]).toEqual(['$course$/top/A'])
    expect(mem.versions).toEqual([])
  })

  it('moveQuestions crée la catégorie de destination si besoin', async () => {
    const [q] = seed(quiz(categoryBlock('$course$/top/A'), mc('Q1')))
    await mount()
    expect(await call((b) => b.moveQuestions(new Map([[q.id, '$course$/top/N'], ['inconnu', 'x']])))).toBe(1)
    expect(byName('Q1').category).toBe('$course$/top/N')
    expect(bank.categories.map((c) => c.path)).toEqual(['$course$/top/A', '$course$/top/N'])
  })
})

describe('actions enchaînées sans rendu entre les deux', () => {
  // Régression : les actions lisaient l'état du dernier rendu ; enchaînées dans la même tâche (restauration d'une
  // sauvegarde : XML, notes, examens, scores), la seconde repartait de la banque d'avant et effaçait l'import.
  it('importXml, importReport, restoreExams puis importScores voient chacun le résultat du précédent', async () => {
    await mount()
    const notes = JSON.stringify({ questions: [{ id_moodle_origine: 7, pertinence: 'Haute', statut: 'Garder' }] })
    await call(async (b) => {
      await b.importXml([file(quiz(mc('Q', 'a', ['id-origine-7']), mc('R')))])
      await b.importReport(file(notes, 'notes.json'))
      await b.restoreExams([{ nom: 'Final', questions: [{ nom: 'R', id_origine: null }, { nom: '', id_origine: 7 }] }])
      await b.importScores([{ origine: 7, titre: '', difficulty: 4, minutes: undefined }])
    })
    expect(bank.questions.map(qName)).toEqual(['Q', 'R'])
    expect(byName('Q').meta).toMatchObject({ difficulty: 4, review: { pertinence: 'Haute' } })
    expect(bank.exams.map((e) => e.items)).toEqual([[byName('R').id, byName('Q').id]])
    expect(stored()).toHaveLength(2)
  })
})
