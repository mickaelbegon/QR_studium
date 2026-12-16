// Application entière montée dans jsdom, avec une banque synthétique en mémoire : parcours des écrans et des gestes
// principaux (catégories, filtres, sélection, clavier, cases à cocher, examens, import, sauvegarde automatique).
//
// Filet pour les remaniements de src/App.tsx, qu'on ne peut pas toujours vérifier à l'écran :
//   QR_SNAP_DIR=<dossier> npx vitest run tests/app.test.tsx
// écrit dans <dossier> le HTML complet de chaque étape (premier passage), puis le compare (passages suivants).
// On lance une fois avant le remaniement, une fois après : toute différence de libellé, de classe ou d'ordre échoue.
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { type Question, emptyReview, qName } from '../src/model'
import { button, choose, cleanup, click, clickButton, flush, mount, text, typeIn } from './helpers/dom'
import { mem, resetMem, seed } from './helpers/memDb'
import { categoryBlock, questionXml, quiz, tagsXml } from './helpers/xml'

vi.mock('../src/db', async () => (await import('./helpers/memDb')).dbMock)

// ---- Banque synthétique ----

const ans = (f: number, t: string) => `<answer fraction="${f}" format="html"><text>${t}</text><feedback format="html"><text></text></feedback></answer>`
const mc = (name: string, text: string, tags: string[] = [], grade = 1) =>
  questionXml('multichoice', name, `<defaultgrade>${grade}</defaultgrade><single>true</single><shuffleanswers>0</shuffleanswers>` + ans(100, 'Bonne') + ans(0, 'Mauvaise 1') + ans(0, 'Mauvaise 2') + (tags.length ? tagsXml(...tags) : ''), `<p>${text}</p>`)
const tf = (name: string, text: string) => questionXml('truefalse', name, '<defaultgrade>1</defaultgrade>' + ans(100, 'true') + ans(0, 'false'), `<p>${text}</p>`)
const sa = (name: string, text: string) => questionXml('shortanswer', name, '<defaultgrade>2</defaultgrade><usecase>0</usecase>' + ans(100, 'newton'), `<p>${text}</p>`)

const BIO = '$course$/top/Cours/Biomécanique'
const CIN = '$course$/top/Cours/Cinématique'
const VIDE = '$course$/top/Cours/Vide'

const BANK = quiz(
  categoryBlock(BIO),
  mc('Levier du coude', 'Quel est le bras de levier du biceps ?', ['id-origine-1', 'niveau-applique', 'pertinence-haute']),
  tf('Force et masse', 'La force est une grandeur vectorielle.'),
  sa('Unité de force', 'Quelle est l’unité de force du SI ?'),
  categoryBlock(CIN),
  mc('Vitesse moyenne', 'Un coureur parcourt 100 m en 10 s. Vitesse ?', ['id-origine-2', 'niveau-sait'], 2),
  mc('Accélération', 'Définition de l’accélération ?', ['id-origine-3']),
  categoryBlock(VIDE),
)

/** Banque de départ : notes de révision, proposition, difficulté, statut, un examen et un rapport. */
function seedBank(): Question[] {
  const qs = seed(BANK, (qs) => {
    qs[0].meta.difficulty = 3
    qs[0].meta.minutes = 2
    qs[0].meta.status = 'validee'
    qs[3].meta.review = { ...emptyReview(), origine: 2, pertinence: 'Moyenne', direction: 'Corriger avant usage', theme: 'Cinématique', probleme: 'La clé est fausse.', correction: 'Corriger la clé.' }
    qs[4].meta.review = { ...emptyReview(), origine: 3, pertinence: 'Faible', direction: 'Améliorer', theme: 'Cinématique', probleme: 'Énoncé flou.' }
    qs[4].meta.proposal = { probleme: 'Distracteurs faibles', type: 'plausibilité', priorite: 'haute', bonne: 'Bonne', actuels: ['Mauvaise 1', 'Mauvaise 2'], proposes: [{ texte: 'Mieux 1', erreur: 'confusion' }, { texte: 'Mieux 2', erreur: 'oubli' }], verifier: false, note: '', image: false }
    qs[1].meta.note = 'À revoir en équipe'
  })
  mem.exams.set('ex1', { id: 'ex1', name: 'Intra', items: [qs[0].id, qs[3].id], created: 10 })
  mem.reports.set('rapport.json', {
    name: 'rapport.json',
    imported: 1,
    data: {
      questions: [
        { id_moodle_origine: 2, pertinence: 'Moyenne', statut: 'Corriger avant usage', theme: 'Cinématique', probleme: 'La clé est fausse.', correction_proposee: 'Corriger la clé.' },
        { id_moodle_origine: 3, pertinence: 'Faible', statut: 'Améliorer', theme: 'Cinématique', probleme: 'Énoncé flou.' },
      ],
      defauts_recurrents: [{ defaut: 'Distracteurs trop courts' }],
      lacunes: [{ theme: 'Dynamique', constat: 'Aucune question' }],
      questions_suggerees: [{ theme: 'Dynamique', enonce: 'Énoncé suggéré sur la deuxième loi ?', options: ['F = ma', 'F = mv'], bonne_reponse: 0 }],
    },
  })
  return qs
}

// ---- Navigateur simulé ----

type Call = { url: string; method: string; body: string }
let calls: Call[] = []
/** Fichiers servis par le faux serveur local : data_prive/ et data_prive/sauvegardes/. */
let served: { origine: Record<string, string>; sauvegardes: Record<string, string> }
let confirms: string[] = []
let prompts: string[] = []
let promptAnswer: string | null = null
/** Réponses successives aux prochains prompt() ; ensuite, `promptAnswer`. */
let promptQueue: (string | null)[] = []
/** Réponse aux confirm() ; les messages sont notés dans `confirms`. */
let confirmAnswer = true
let downloads: string[] = []
let c: HTMLDivElement

const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  resetMem()
  localStorage.clear()
  calls = []
  confirms = []
  prompts = []
  promptAnswer = null
  promptQueue = []
  confirmAnswer = true
  downloads = []
  served = { origine: {}, sauvegardes: {} }
  vi.stubGlobal('fetch', async (input: string, init?: { method?: string; body?: Blob }) => {
    const url = new URL(input, 'http://localhost')
    const method = init?.method ?? 'GET'
    calls.push({ url: input, method, body: init?.body ? await init.body.text() : '' })
    if (url.pathname === '/api/data-prive') {
      const dir = url.searchParams.get('dossier') === 'sauvegardes' ? served.sauvegardes : served.origine
      const name = url.searchParams.get('name')
      if (name === null) return json(Object.entries(dir).map(([n, body]) => ({ name: n, size: body.length, mtime: 1_700_000_000_000 })))
      return name in dir ? new Response(dir[name]) : new Response('', { status: 404 })
    }
    if (url.pathname === '/api/sauvegarde') return json({ ok: true })
    if (url.pathname === '/api/claude') return json({ mode: 'none', model: '' })
    return new Response('', { status: 404 })
  })
  vi.stubGlobal('confirm', (msg: string) => (confirms.push(msg), confirmAnswer))
  vi.stubGlobal('prompt', (msg: string) => (prompts.push(msg), promptQueue.length ? promptQueue.shift()! : promptAnswer))
  vi.stubGlobal('alert', (msg: string) => {
    throw new Error('alert inattendue : ' + msg)
  })
  // jsdom ne sait ni faire défiler, ni télécharger, ni imprimer.
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  URL.createObjectURL = () => 'blob:test'
  URL.revokeObjectURL = () => {}
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download)
  })
})

afterEach(async () => {
  await cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Monte l'application et attend la fin du chargement (banque, puis fichiers de data_prive/). */
async function start(): Promise<HTMLDivElement> {
  c = (await mount(<App />)).container
  await settle()
  return c
}
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await flush()
}
/** Attend qu'une condition devienne vraie (chaînes de lectures de fichiers et d'écritures asynchrones). */
async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ok(); i++) await flush()
}

// ---- Lecture de l'écran ----

const all = (sel: string, root: ParentNode = c) => [...root.querySelectorAll<HTMLElement>(sel)]
const rows = () => all('.q-row .q-name').map((el) => text(el))
const activeRow = () => text(c.querySelector('.q-row.active .q-name'))
/** Chaque catégorie de la colonne de gauche : nom, (questions dans l'examen en cours), nombre de questions. */
const cats = () => all('.sidebar .cat').map((el) => [...el.children].map((x) => text(x)).join(' '))
const cat = (label: string) => all('.sidebar .cat').find((el) => text(el.querySelector('.grow')) === label)
const toast = () => text(c.querySelector('.toast'))
const nav = (label: string) => all('header nav button').find((b) => text(b).startsWith(label))
const select = (firstOption: string, root: ParentNode = c) => all('select', root).find((s) => text(s.querySelector('option')) === firstOption) as HTMLSelectElement | undefined
const row = (name: string) => all('.q-row').find((r) => text(r.querySelector('.q-name')) === name)!
const openRow = (name: string) => click(row(name))
const stored = () => [...mem.questions.values()]
const key = async (k: string, target: EventTarget = document.body) => {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
  })
}

/** Compare le HTML complet de l'écran à celui d'un passage précédent (seulement si QR_SNAP_DIR est défini). */
async function snap(label: string): Promise<void> {
  const dir = process.env.QR_SNAP_DIR
  if (!dir) return
  const name = label + '.html'
  // Un élément par ligne : une différence se lit dans un diff ordinaire.
  await expect(document.body.innerHTML.replace(/></g, '>\n<')).toMatchFileSnapshot(`${dir}/${name}`)
}

// ---- Tests ----

describe('banque vide', () => {
  it('invite à importer, sans liste ni filtres', async () => {
    await start()
    expect(text(c.querySelector('.empty h1'))).toBe('Aucune question pour l’instant')
    expect(c.querySelector('.layout')).toBeNull()
    expect(text(nav('Banque'))).toBe('Banque 0')
    expect(nav('Rapport')).toBeUndefined()
    await snap('vide')
  })

  it('le menu « Nouvelle question » crée un brouillon et ouvre l’éditeur', async () => {
    await start()
    await clickButton(c, 'Choix multiple')
    await settle()
    expect(stored().map((q) => [q.type, qName(q), q.meta.status])).toEqual([['multichoice', 'Nouvelle question', 'brouillon']])
    expect(rows()).toEqual(['Nouvelle question'])
    expect(button(c, 'Modifier')).toBeNull()
    expect(c.querySelector('.detail')!.querySelector('input, [contenteditable]')).not.toBeNull()
    await snap('nouvelle-question')
  })
})

describe('banque : liste, catégories et filtres', () => {
  beforeEach(() => void seedBank())

  it('affiche l’arbre des catégories, les compteurs et toutes les questions dans l’ordre de la banque', async () => {
    await start()
    expect(text(nav('Banque'))).toBe('Banque 5')
    expect(text(nav('Examens'))).toBe('Examens 1')
    expect(nav('Rapport')).toBeDefined()
    expect(cats()).toEqual(['Toutes les questions 5', 'Cours 5', 'Biomécanique 3', 'Cinématique 2', 'Vide 0'])
    expect(rows()).toEqual(['Levier du coude', 'Force et masse', 'Unité de force', 'Vitesse moyenne', 'Accélération'])
    expect(text(c.querySelector('.list-count'))).toBe('5 questions · 7 points · difficulté 3 · 2 min')
    expect(text(c.querySelector('.detail'))).toBe('Sélectionnez une question dans la liste.')
    // Catégorie vide : le bouton de nettoyage la compte.
    expect(button(c, 'Vides (1)')).not.toBeNull()
    await snap('banque')
  })

  it('pastilles d’une ligne : type, statut, niveau, score, pertinence, note de révision, distracteurs', async () => {
    await start()
    const levier = row('Levier du coude')
    expect(text(levier.querySelector('.badge'))).toBe('QCM')
    expect(levier.querySelector('.dot.s-validee')).not.toBeNull()
    expect(text(levier.querySelector('.level'))).toBe('appl.')
    expect(text(levier.querySelector('.score'))).toBe('D3 · 2 min')
    expect(text(levier.querySelector('.pert'))).toBe('H')
    expect(text(levier.querySelector('.q-snippet'))).toBe('Quel est le bras de levier du biceps ?')
    expect(all('.chip', row('Vitesse moyenne')).map((x) => text(x))).toEqual(['À corriger'])
    expect(all('.chip', row('Accélération')).map((x) => text(x))).toEqual(['Améliorer', 'Distr.'])
    expect(text(row('Accélération').querySelector('.pert'))).toBe('F')
    expect(text(row('Force et masse').querySelector('.badge'))).toBe('V/F')
  })

  it('examen en cours : compteurs par catégorie et bouton ✓ / + sur chaque ligne', async () => {
    localStorage.setItem('qr.exam', 'ex1')
    await start()
    expect(cats()).toEqual(['Toutes les questions (2) 5', 'Cours (2) 5', 'Biomécanique (1) 3', 'Cinématique (1) 2', 'Vide (0) 0'])
    expect(all('.q-row .add').map((b) => text(b))).toEqual(['✓', '+', '+', '✓', '+'])
    expect(text(c.querySelector('.exam-stats'))).toBe('difficulté 3 · 2 min')
    await click(row('Force et masse').querySelector('.add'))
    await settle()
    expect(mem.exams.get('ex1')!.items).toHaveLength(3)
    expect(all('.q-row .add').map((b) => text(b))).toEqual(['✓', '✓', '+', '✓', '+'])
    // Cliquer le bouton n'ouvre pas la question.
    expect(activeRow()).toBe('')
    await snap('examen-en-cours')
  })

  it('une catégorie filtre la liste (sous-catégories comprises)', async () => {
    await start()
    await click(cat('Cinématique'))
    expect(rows()).toEqual(['Vitesse moyenne', 'Accélération'])
    expect(text(c.querySelector('.list-count'))).toBe('2 questions · 3 points')
    await click(cat('Cours'))
    expect(rows()).toHaveLength(5)
    await click(cat('Vide'))
    expect(rows()).toEqual([])
    expect(text(c.querySelector('.rows'))).toBe('Aucune question ne correspond aux filtres.')
    await click(cat('Toutes les questions'))
    expect(rows()).toHaveLength(5)
  })

  it('recherche tolérante (accents, casse) dans énoncés, réponses et étiquettes ; les mots se cumulent', async () => {
    await start()
    const search = c.querySelector<HTMLInputElement>('input[type=search]')!
    await typeIn(search, 'ACCELERATION')
    expect(rows()).toEqual(['Accélération'])
    await typeIn(search, 'force unite')
    expect(rows()).toEqual(['Unité de force'])
    await typeIn(search, 'niveau-sait')
    expect(rows()).toEqual(['Vitesse moyenne'])
    await typeIn(search, '')
    expect(rows()).toHaveLength(5)
  })

  it('filtres de la colonne de gauche : type, statut, direction, pertinence, niveau, difficulté, distracteurs', async () => {
    await start()
    const pick = async (first: string, value: string, expected: string[]) => {
      await choose(select(first, c.querySelector('.sidebar')!), value)
      expect(rows(), `${first} = ${value}`).toEqual(expected)
      await choose(select(first, c.querySelector('.sidebar')!), '')
      expect(rows()).toHaveLength(5)
    }
    await pick('Tous les types', 'truefalse', ['Force et masse'])
    await pick('Tous les statuts', 'validee', ['Levier du coude'])
    await pick('Tous les statuts', 'aucun', ['Force et masse', 'Unité de force', 'Vitesse moyenne', 'Accélération'])
    await pick('Toutes les directions', 'Améliorer', ['Accélération'])
    await pick('Toutes les pertinences', 'Haute', ['Levier du coude'])
    await pick('Toutes les pertinences', 'Moyenne', ['Vitesse moyenne'])
    await pick('Tous les niveaux', 'sait', ['Vitesse moyenne'])
    await pick('Tous les niveaux', 'aucun', ['Force et masse', 'Unité de force', 'Accélération'])
    await pick('Toutes les difficultés', '3', ['Levier du coude'])
    await pick('Toutes les difficultés', 'aucune', ['Force et masse', 'Unité de force', 'Vitesse moyenne', 'Accélération'])
    const checks = all('.sidebar label.check')
    expect(checks.map((l) => text(l))).toEqual(['Avec alertes seulement', 'Avec distracteurs proposés (1)'])
    await click(checks[1].querySelector('input'))
    expect(rows()).toEqual(['Accélération'])
    // Les filtres se cumulent avec la catégorie.
    await click(cat('Biomécanique'))
    expect(rows()).toEqual([])
    await snap('filtres')
  })

  it('les filtres facultatifs n’apparaissent que si la banque s’y prête', async () => {
    resetMem()
    seed(quiz(tf('Seule', 'Énoncé')))
    await start()
    expect(all('.sidebar select').map((s) => text(s.querySelector('option')))).toEqual(['Tous les types', 'Tous les statuts'])
    expect(all('.sidebar label.check').map((l) => text(l))).toEqual(['Avec alertes seulement'])
    expect(button(c, 'Vides')).toBeNull()
  })
})

describe('banque : question sélectionnée', () => {
  beforeEach(() => void seedBank())

  it('détail : barre d’actions, métadonnées, étiquettes, examens, onglets', async () => {
    localStorage.setItem('qr.exam', 'ex1')
    await start()
    await openRow('Levier du coude')
    expect(activeRow()).toBe('Levier du coude')
    const detail = c.querySelector('.detail')!
    expect(all('.detail-bar > button', detail).map((b) => text(b))).toEqual(['Modifier', 'Dupliquer en variante', 'Vue étudiant ↗', 'Retirer de l’examen', 'Supprimer'])
    expect(text(detail.querySelector('h2'))).toBe('Levier du coude')
    expect(all('.meta', detail).map((m) => text(m))[0]).toBe('Choix multiple1 ptCours › Biomécaniqueid-origine-1niveau-appliquepertinence-haute')
    expect(all('.meta', detail).map((m) => text(m))[2]).toBe('Utilisée dans : Intra')
    expect(all('.tabs button', detail).map((b) => text(b))).toEqual(['Aperçu avec corrigé', 'Vue étudiant', 'Historique'])
    expect(detail.querySelector('.preview')).not.toBeNull()
    expect(all('.move option', detail).map((o) => text(o))).toEqual(['Déplacer vers…', 'Biomécanique', 'Cinématique', 'Vide'])
    await snap('detail')
  })

  it('onglets : vue étudiant puis historique ; changer de question quitte l’historique', async () => {
    await start()
    await openRow('Force et masse')
    await clickButton(c.querySelector('.tabs')!, 'Vue étudiant')
    expect(c.querySelector('.detail .stu')).not.toBeNull()
    expect(c.querySelector('.detail .preview')).toBeNull()
    await snap('onglet-etudiant')
    await clickButton(c.querySelector('.tabs')!, 'Historique')
    await settle()
    expect(text(c.querySelector('.detail-body > .hint'))).toContain('Aucune version antérieure')
    await openRow('Unité de force')
    expect(c.querySelector('.tabs .on')!.textContent!.trim()).toBe('Aperçu avec corrigé')
  })

  it('statut, difficulté, temps et note privée s’enregistrent sans entrée d’historique', async () => {
    await start()
    await openRow('Force et masse')
    const id = stored().find((q) => qName(q) === 'Force et masse')!.id
    const metas = all('.detail .meta')[1]
    await choose(select('Aucun statut', metas), 'a_reviser')
    await choose(select('Difficulté —', metas), '4')
    await settle()
    expect(mem.questions.get(id)!.meta).toMatchObject({ status: 'a_reviser', difficulty: 4, note: 'À revoir en équipe' })
    expect(mem.versions).toHaveLength(0)
    expect(row('Force et masse').querySelector('.dot.s-a_reviser')).not.toBeNull()
    expect(text(row('Force et masse').querySelector('.score'))).toBe('D4')
  })

  it('le niveau est une étiquette : la changer crée une version', async () => {
    await start()
    await openRow('Force et masse')
    await choose(select('Niveau —', all('.detail .meta')[1]), 'comprend')
    await settle()
    const q = stored().find((q) => qName(q) === 'Force et masse')!
    expect(q.tags).toEqual(['niveau-comprend'])
    expect(mem.versions.map((v) => v.note)).toEqual(['Niveau modifié'])
    expect(text(row('Force et masse').querySelector('.level'))).toBe('compr.')
  })

  it('« Déplacer vers… » change la catégorie et l’annonce', async () => {
    await start()
    await openRow('Force et masse')
    await choose(c.querySelector<HTMLSelectElement>('.detail-bar .move'), CIN)
    await settle()
    expect(stored().find((q) => qName(q) === 'Force et masse')!.category).toBe(CIN)
    expect(toast()).toBe('Déplacée vers « Cours › Cinématique ».')
    expect(cats()).toEqual(['Toutes les questions 5', 'Cours 5', 'Biomécanique 2', 'Cinématique 3', 'Vide 0'])
  })

  it('« Modifier » ouvre l’éditeur ; « Dupliquer en variante » crée une copie en brouillon, ouverte dans l’éditeur', async () => {
    await start()
    await openRow('Unité de force')
    await clickButton(c, 'Modifier')
    expect(c.querySelector('.detail-bar')).toBeNull()
    await snap('editeur')
    await clickButton(c.querySelector('.detail')!, 'Annuler')
    expect(c.querySelector('.detail-bar')).not.toBeNull()
    await clickButton(c, 'Dupliquer en variante')
    await settle()
    expect(rows()).toContain('Unité de force (variante)')
    expect(activeRow()).toBe('Unité de force (variante)')
    expect(c.querySelector('.detail-bar')).toBeNull()
    expect(stored().find((q) => qName(q) === 'Unité de force (variante)')!.meta.status).toBe('brouillon')
  })

  it('« Supprimer » retire la question de la banque et des examens, après confirmation', async () => {
    await start()
    await openRow('Levier du coude')
    await clickButton(c.querySelector('.detail-bar')!, 'Supprimer')
    await settle()
    expect(confirms).toEqual(['Supprimer définitivement « Levier du coude » de la banque locale ?'])
    expect(rows()).not.toContain('Levier du coude')
    expect(mem.exams.get('ex1')!.items).toHaveLength(1)
    expect(text(c.querySelector('.detail'))).toBe('Sélectionnez une question dans la liste.')
  })

  it('temps estimé et note privée s’enregistrent en quittant le champ', async () => {
    await start()
    await openRow('Unité de force')
    const blur = async (el: HTMLInputElement, value: string) => {
      await typeIn(el, value)
      await act(async () => {
        el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
      })
      await settle()
    }
    await blur(c.querySelector<HTMLInputElement>('.detail .minutes input')!, '2.5')
    await blur(c.querySelector<HTMLInputElement>('.detail input[placeholder^="Note privée"]')!, 'À discuter')
    expect(stored().find((q) => qName(q) === 'Unité de force')!.meta).toMatchObject({ minutes: 2.5, note: 'À discuter' })
    expect(text(row('Unité de force').querySelector('.score'))).toBe('2,5 min')
    expect(mem.versions).toHaveLength(0)
  })

  it('proposition de distracteurs : « Écarter » la retire ; note de révision : « Supprimer la note » la retire', async () => {
    await start()
    await openRow('Accélération')
    await snap('proposition')
    await clickButton(c.querySelector('.detail')!, 'Écarter la proposition')
    await settle()
    expect(stored().find((q) => qName(q) === 'Accélération')!.meta.proposal).toBeUndefined()
    expect(all('.chip', row('Accélération')).map((x) => text(x))).toEqual(['Améliorer'])
    await clickButton(c.querySelector('.detail')!, 'Supprimer la note')
    await settle()
    expect(confirms).toEqual(['Supprimer la note de révision de cette question ?'])
    expect(stored().find((q) => qName(q) === 'Accélération')!.meta.review).toMatchObject({ removed: true, edited: true, origine: 3, direction: '', theme: 'Cinématique' })
    expect(row('Accélération').querySelector('.chip')).toBeNull()
  })

  it('historique : une modification y laisse l’ancienne version, que l’on peut restaurer', async () => {
    await start()
    await openRow('Force et masse')
    await choose(select('Niveau —', all('.detail .meta')[1]), 'comprend')
    await settle()
    await clickButton(c.querySelector('.tabs')!, 'Historique')
    await settle()
    expect(all('.history .version')).toHaveLength(1)
    expect(text(c.querySelector('.history .version .grow'))).toContain('remplacée avec la note : Niveau modifié')
    await clickButton(c.querySelector('.history')!, 'Voir')
    expect(c.querySelector('.history .preview')).not.toBeNull()
    await clickButton(c.querySelector('.history')!, 'Restaurer')
    await settle()
    expect(stored().find((q) => qName(q) === 'Force et masse')!.tags).toEqual([])
    expect(mem.versions.map((v) => v.note)).toEqual(['Niveau modifié', 'Restauration d’une version antérieure'])
  })

  it('modification en cours : changer de question demande confirmation, et un refus garde l’éditeur ouvert', async () => {
    await start()
    await openRow('Unité de force')
    await clickButton(c, 'Modifier')
    // Sans modification, on quitte l'éditeur sans question.
    await openRow('Force et masse')
    expect(confirms).toEqual([])
    expect(activeRow()).toBe('Force et masse')
    await clickButton(c, 'Modifier')
    await typeIn(c.querySelector<HTMLInputElement>('.detail input[placeholder^="Note de modification"]'), 'x')
    await typeIn(all('.detail input').find((i) => (i as HTMLInputElement).value === 'Force et masse') as HTMLInputElement, 'Force, masse')
    confirmAnswer = false
    await openRow('Unité de force')
    expect(confirms).toEqual(['Abandonner les modifications non enregistrées ?'])
    expect(activeRow()).toBe('Force et masse')
    expect(c.querySelector('.detail-bar')).toBeNull()
    await click(nav('Examens'))
    expect(text(nav('Banque'))).toBe('Banque 5')
    expect(c.querySelector('.q-row')).not.toBeNull()
    confirmAnswer = true
    await openRow('Unité de force')
    expect(activeRow()).toBe('Unité de force')
    expect(c.querySelector('.detail-bar')).not.toBeNull()
    expect(rows()).toContain('Force et masse')
  })

  it('enregistrer depuis l’éditeur : nouvelle version, message, retour à l’aperçu', async () => {
    await start()
    await openRow('Force et masse')
    await clickButton(c, 'Modifier')
    await typeIn(all('.detail input').find((i) => (i as HTMLInputElement).value === 'Force et masse') as HTMLInputElement, 'Force, masse')
    await clickButton(c.querySelector('.detail')!, 'Enregistrer')
    await settle()
    expect(rows()).toContain('Force, masse')
    expect(mem.versions).toHaveLength(1)
    expect(toast()).toBe('Question enregistrée (version précédente conservée dans l’historique).')
    expect(c.querySelector('.detail-bar')).not.toBeNull()
  })

  it('note de révision : « J’ai corrigé cette question » remet la question à « Garder » et l’annonce', async () => {
    await start()
    await openRow('Vitesse moyenne')
    await snap('note-de-revision')
    await clickButton(c.querySelector('.detail')!, 'J’ai corrigé cette question')
    await settle()
    const q = stored().find((q) => qName(q) === 'Vitesse moyenne')!
    expect(q.meta.review).toMatchObject({ direction: 'Garder', probleme: '', correction: '', edited: true, pertinence: 'Moyenne' })
    expect(toast()).toBe('Marquée comme corrigée. Sa catégorie n’a pas changé.')
    expect(row('Vitesse moyenne').querySelector('.chip')).toBeNull()
  })
})

describe('clavier', () => {
  beforeEach(() => void seedBank())

  it('↓ ↑ j k parcourent la liste filtrée, e ouvre l’éditeur, a ajoute à l’examen, / va à la recherche', async () => {
    localStorage.setItem('qr.exam', 'ex1')
    await start()
    await key('ArrowDown')
    expect(activeRow()).toBe('Levier du coude')
    await key('j')
    await key('j')
    expect(activeRow()).toBe('Unité de force')
    await key('ArrowUp')
    expect(activeRow()).toBe('Force et masse')
    await key('k')
    await key('k')
    expect(activeRow()).toBe('Levier du coude')
    await key('a')
    await settle()
    expect(mem.exams.get('ex1')!.items).toHaveLength(1)
    await key('/')
    expect(document.activeElement).toBe(c.querySelector('input[type=search]'))
    // Dans un champ de saisie, les raccourcis sont inactifs.
    await key('j', c.querySelector('input[type=search]')!)
    expect(activeRow()).toBe('Levier du coude')
    await key('e')
    expect(c.querySelector('.detail-bar')).toBeNull()
    // En édition, les raccourcis sont inactifs.
    await key('j')
    expect(activeRow()).toBe('Levier du coude')
  })

  it('la navigation s’arrête aux extrémités et suit le filtre', async () => {
    await start()
    await click(cat('Cinématique'))
    await key('k')
    expect(activeRow()).toBe('Vitesse moyenne')
    await key('j')
    await key('j')
    await key('j')
    expect(activeRow()).toBe('Accélération')
  })
})

describe('cases à cocher et actions en lot', () => {
  beforeEach(() => void seedBank())
  const picks = () => all('.q-row .pick') as HTMLInputElement[]
  const bulk = () => c.querySelector('.bulk')!

  it('cocher, tout cocher, décocher ; Maj+clic coche la plage', async () => {
    await start()
    expect(text(bulk())).toBe('Tout cocher')
    await click(picks()[1])
    expect(text(bulk().querySelector('label'))).toBe('1 sélectionnée')
    expect(all('button', bulk()).map((b) => text(b))).toEqual(['Décocher', 'Supprimer (1)'])
    expect(activeRow()).toBe('')
    await act(async () => {
      picks()[3].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    })
    expect(picks().map((p) => p.checked)).toEqual([false, true, true, true, false])
    await snap('cochees')
    await clickButton(bulk(), 'Décocher')
    expect(picks().some((p) => p.checked)).toBe(false)
    await click(bulk().querySelector('label input'))
    expect(picks().every((p) => p.checked)).toBe(true)
    expect(text(bulk().querySelector('label'))).toBe('5 sélectionnées')
  })

  it('supprimer en lot puis « Annuler » rétablit questions et examens', async () => {
    await start()
    await click(picks()[0])
    await click(picks()[1])
    await clickButton(bulk(), 'Supprimer (2)')
    await settle()
    expect(confirms).toEqual(['Supprimer 2 questions de la banque locale ?'])
    expect(rows()).toEqual(['Unité de force', 'Vitesse moyenne', 'Accélération'])
    expect(mem.exams.get('ex1')!.items).toHaveLength(1)
    expect(toast()).toBe('2 questions supprimées.Annuler')
    await clickButton(c.querySelector('.toast')!, 'Annuler')
    await settle()
    expect(rows()).toEqual(['Levier du coude', 'Force et masse', 'Unité de force', 'Vitesse moyenne', 'Accélération'])
    expect(mem.exams.get('ex1')!.items).toHaveLength(2)
    expect(toast()).toBe('2 questions rétablies.')
  })

  it('déplacer en lot vers une catégorie existante, puis vers une nouvelle', async () => {
    await start()
    await click(picks()[0])
    await click(picks()[1])
    expect(all('.bulk .move option').map((o) => text(o))).toEqual(['Déplacer (2) vers…', 'Biomécanique', 'Cinématique', 'Vide', '+ Nouvelle catégorie…'])
    await choose(c.querySelector<HTMLSelectElement>('.bulk .move'), VIDE)
    await settle()
    expect(toast()).toBe('2 questions déplacées vers « Cours › Vide ».Annuler')
    // L'arbre suit l'ordre de la banque : « Vide » reçoit les deux premières questions et passe devant.
    expect(cats()).toEqual(['Toutes les questions 5', 'Cours 5', 'Vide 2', 'Biomécanique 1', 'Cinématique 2'])
    expect(picks().some((p) => p.checked)).toBe(false)
    await clickButton(c.querySelector('.toast')!, 'Annuler')
    await settle()
    expect(cats()).toContain('Biomécanique 3')
    expect(toast()).toBe('2 questions remises dans leur catégorie d’origine.')

    await click(picks()[4])
    promptAnswer = 'Cours › Dynamique / statique'
    await choose(c.querySelector<HTMLSelectElement>('.bulk .move'), all('.bulk .move option').pop()!.getAttribute('value')!)
    await settle()
    expect(stored().find((q) => qName(q) === 'Accélération')!.category).toBe('$course$/top/Cours/Dynamique // statique')
    expect(cats()).toContain('Dynamique / statique 1')
  })
})

describe('catégories', () => {
  beforeEach(() => void seedBank())

  it('renommer la catégorie sélectionnée', async () => {
    await start()
    expect((button(c, 'Renommer') as HTMLButtonElement).disabled).toBe(true)
    await click(cat('Biomécanique'))
    promptAnswer = 'Biomécanique du coude'
    await clickButton(c, 'Renommer')
    await settle()
    expect(cats()).toContain('Biomécanique du coude 3')
    expect(toast()).toBe('Catégorie renommée en « Biomécanique du coude » (3 questions concernées).')
    // La catégorie renommée reste sélectionnée.
    expect(rows()).toHaveLength(3)
    expect(text(c.querySelector('.cat.active .grow'))).toBe('Biomécanique du coude')
  })

  it('« Remplacer… » : expression régulière sur les noms, aperçu à confirmer, fusion des catégories homonymes', async () => {
    await start()
    await click(cat('Cinématique'))
    promptQueue = ['^(Biomécanique|Cinématique)$', 'Mécanique']
    await clickButton(c, 'Remplacer…')
    await settle()
    expect(confirms[0]).toContain('2 catégories à renommer :')
    expect(confirms[0]).toContain('• Cours › Biomécanique\n   → Cours › Mécanique')
    expect(cats()).toEqual(['Toutes les questions 5', 'Cours 5', 'Mécanique 5', 'Vide 0'])
    expect(toast()).toBe('2 catégories renommées (5 questions concernées).')
    // La sélection de catégorie est levée.
    expect(rows()).toHaveLength(5)

    promptQueue = ['introuvable', '']
    await clickButton(c, 'Remplacer…')
    expect(toast()).toBe('Aucun nom de catégorie ne contient ce texte.')
    promptQueue = [null]
    await clickButton(c, 'Remplacer…')
    expect(prompts).toHaveLength(5)
  })

  it('supprimer les catégories vides', async () => {
    await start()
    await clickButton(c, 'Vides (1)')
    await settle()
    expect(confirms[0]).toContain('Supprimer 1 catégorie vide ?')
    expect(cats()).toEqual(['Toutes les questions 5', 'Cours 5', 'Biomécanique 3', 'Cinématique 2'])
    expect(toast()).toBe('1 catégorie vide supprimée.')
    expect(button(c, 'Vides')).toBeNull()
  })
})

describe('autres vues', () => {
  beforeEach(() => void seedBank())

  it('Examens puis Rapport, et retour à la banque', async () => {
    await start()
    await click(nav('Examens'))
    expect(text(c.querySelector('.sidebar .side-title'))).toBe('Examens')
    expect(c.querySelector('.current-exam')).toBeNull()
    await snap('examens')
    await click(nav('Rapport'))
    await snap('rapport')
    await click(nav('Banque'))
    expect(rows()).toHaveLength(5)
    expect(c.querySelector('.current-exam')).not.toBeNull()
  })

  it('choisir l’examen en cours le mémorise', async () => {
    await start()
    const current = c.querySelector<HTMLSelectElement>('.current-exam select')!
    expect(all('option', current).map((o) => text(o))).toEqual(['(aucun)', 'Intra (2)'])
    await choose(current, 'ex1')
    expect(localStorage.getItem('qr.exam')).toBe('ex1')
    await choose(current, '')
    expect(localStorage.getItem('qr.exam')).toBeNull()
  })

  it('panneau Claude : s’ouvre et se referme ; les poignées règlent et mémorisent la largeur des colonnes', async () => {
    await start()
    expect(c.querySelector('.app')!.className).toBe('app')
    await clickButton(c.querySelector('header')!, 'Claude')
    await settle()
    expect(c.querySelector('.app')!.className).toBe('app with-claude')
    await snap('claude')
    expect(document.documentElement.style.getPropertyValue('--w-list')).toBe('380px')
    localStorage.setItem('qr.cols', '{}')
    await act(async () => {
      c.querySelector('.col-grip.g-list')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    expect(JSON.parse(localStorage.getItem('qr.cols')!)).toEqual({ side: 240, list: 380, claude: 440 })
  })

  it('largeurs de colonnes mémorisées relues au lancement', async () => {
    localStorage.setItem('qr.cols', JSON.stringify({ list: 500 }))
    await start()
    const css = document.documentElement.style
    expect([css.getPropertyValue('--w-side'), css.getPropertyValue('--w-list'), css.getPropertyValue('--w-claude')]).toEqual(['240px', '500px', '440px'])
  })
})

describe('menu Exporter', () => {
  beforeEach(() => void seedBank())
  const menu = () => all('details.menu').find((d) => text(d.querySelector('summary')) === 'Exporter')!

  it('propose les exports selon le contexte et télécharge un fichier horodaté', async () => {
    localStorage.setItem('qr.exam', 'ex1')
    await start()
    await click(cat('Cinématique'))
    expect(all('button', menu()).map((b) => text(b))).toEqual([
      'Les 2 questions affichées',
      'Toute la banque (5)',
      'Notes de révision (JSON)',
      'L’examen « Intra »',
      'Appliquer un fichier corrigé (XML)…',
      'Nettoyer la mise en forme…',
      'Restaurer la dernière sauvegarde…',
      'Vider la banque locale',
    ])
    await clickButton(menu(), 'Les 2 questions affichées')
    expect(downloads[0]).toMatch(/^questions-Cinématique-\d{8}-\d{4}\.xml$/)
    expect(toast()).toBe('2 questions exportées au format Moodle XML.')
    await clickButton(menu(), 'Toute la banque')
    expect(downloads[1]).toMatch(/^questions-banque-\d{8}-\d{4}\.xml$/)
    await clickButton(menu(), 'L’examen')
    expect(downloads[2]).toMatch(/^questions-Intra-\d{8}-\d{4}\.xml$/)
    await clickButton(menu(), 'Notes de révision')
    expect(downloads[3]).toMatch(/^rapport-notes-\d{8}-\d{4}\.json$/)
    expect(toast()).toBe('Notes exportées au format JSON.')
  })

  it('« Nettoyer la mise en forme » : rien à faire sur une banque propre', async () => {
    await start()
    await clickButton(menu(), 'Nettoyer la mise en forme')
    expect(toast()).toBe('Rien à nettoyer : aucune question n’a de paragraphe vide ni de saut de ligne en trop.')
  })

  it('« Nettoyer la mise en forme » : liste les questions concernées, puis nettoie en gardant l’ancienne version', async () => {
    resetMem()
    seed(quiz(mc('Propre', 'Texte'), mc('Sale', 'Texte</p><p></p><p><br>')))
    await start()
    await clickButton(menu(), 'Nettoyer la mise en forme')
    await settle()
    expect(confirms[0]).toContain('1 question a des paragraphes vides ou des sauts de ligne en trop')
    expect(confirms[0]).toContain('• Sale')
    expect(toast()).toBe('Mise en forme nettoyée dans 1 question.')
    expect(mem.versions.map((v) => v.note)).toEqual(['Mise en forme nettoyée'])
  })

  it('« Appliquer un fichier corrigé » : remplace le contenu des questions reconnues, après confirmation', async () => {
    await start()
    const input = menu().querySelector<HTMLInputElement>('input[type=file]')!
    const apply = async (xml: string) => {
      Object.defineProperty(input, 'files', { configurable: true, value: [new File([xml], 'corrige.xml')] })
      await act(async () => {
        input.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await settle()
    }
    await apply(quiz(mc('Levier du coude', 'Énoncé corrigé', ['id-origine-1']), tf('Force et masse', 'La force est une grandeur vectorielle.'), tf('Inconnue', 'x')))
    expect(confirms[0]).toContain('« corrige.xml » modifie 1 question de la banque (1 identique, 1 sans correspondance dans la banque (ignorée)).')
    expect(toast()).toBe('1 question mise à jour depuis « corrige.xml ».')
    expect(text(row('Levier du coude').querySelector('.q-snippet'))).toBe('Énoncé corrigé')
    expect(mem.versions.map((v) => v.note)).toEqual(['Mise à jour depuis corrige.xml'])
    await apply(quiz(tf('Force et masse', 'La force est une grandeur vectorielle.')))
    expect(toast()).toBe('Aucune question à mettre à jour : 1 identique.')
  })

  it('« Vider la banque locale » efface tout et note de ne pas restaurer la sauvegarde au prochain lancement', async () => {
    await start()
    await clickButton(menu(), 'Vider la banque locale')
    await settle()
    expect(mem.questions.size).toBe(0)
    expect(localStorage.getItem('qr.fresh')).toBe('1')
    expect(c.querySelector('.empty')).not.toBeNull()
  })
})

describe('import de fichiers déposés', () => {
  const drop = async (...files: File[]) => {
    const ev = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'dataTransfer', { value: { files } })
    await act(async () => {
      c.querySelector('.app')!.dispatchEvent(ev)
    })
    await settle()
  }
  const file = (name: string, body: unknown) => new File([typeof body === 'string' ? body : JSON.stringify(body)], name)

  it('XML : ajoute les questions, ignore celles déjà présentes', async () => {
    await start()
    await drop(file('banque.xml', BANK))
    expect(rows()).toHaveLength(5)
    expect(toast()).toBe('5 questions importées.')
    await drop(file('banque.xml', BANK))
    expect(toast()).toBe('0 question importée, 5 déjà présentes ignorées.')
  })

  it('JSON reconnus à leur contenu : titres, niveaux, étiquettes, scores, distracteurs, rapport', async () => {
    seedBank()
    await start()
    await drop(file('titres.json', [{ id_origine: 1, nouveau: 'Bras de levier du biceps' }, { id_origine: 99, nouveau: 'Inconnue' }]))
    expect(confirms[0]).toContain('« titres.json » renomme 1 question (0 déjà à jour, 1 sans correspondance).')
    expect(toast()).toBe('« titres.json » : 1 question renommée.')
    expect(rows()[0]).toBe('Bras de levier du biceps')

    await drop(file('niveaux.json', [{ cle: '3', niveau: 'analyse' }, { cle: 'T:Force et masse', niveau: 'sait' }]))
    expect(toast()).toBe('« niveaux.json » : niveau attribué à 2 questions.')
    expect(all('.q-row .level').map((x) => text(x))).toEqual(['appl.', 'sait', 'sait', 'anal.'])

    await drop(file('scores.json', [{ cle: '2', difficulte: 5, temps_min: '1,5' }]))
    expect(toast()).toBe('« scores.json » : difficulté et temps appliqués à 1 question sur 1.')
    expect(text(row('Vitesse moyenne').querySelector('.score'))).toBe('D5 · 1,5 min')

    await drop(file('distracteurs.json', [{ id_origine: 1, probleme: 'Faibles', distracteurs_proposes: [{ texte: 'Autre' }] }]))
    expect(toast()).toBe('« distracteurs.json » : 1 proposition de distracteurs rattachée sur 1.')

    await drop(file('notes.json', { questions: [{ id_moodle_origine: 1, pertinence: 'Haute', statut: 'Améliorer', probleme: 'Trop long' }] }))
    expect(toast()).toBe('rapport « notes.json » : 1 note rattachée sur 1.')
    expect(all('.chip', row('Bras de levier du biceps')).map((x) => text(x))).toEqual(['Améliorer', 'Distr.'])
  })

  it('fichier d’étiquettes : une étiquette par famille, après confirmation ; un refus n’écrit rien', async () => {
    seedBank()
    await start()
    const tags = [{ cle: '1', etiquette: 'papier-a' }, { cle: 'T:Force et masse', etiquette: 'papier-b' }, { cle: '42', etiquette: 'papier-a' }]
    confirmAnswer = false
    await drop(file('etiquettes.json', tags))
    expect(confirms[0]).toContain('« etiquettes.json » pose une étiquette (papier-a, papier-b) sur 2 questions (0 déjà à jour, 1 sans correspondance).')
    expect(toast()).toBe('« etiquettes.json » : attribution annulée.')
    expect(mem.versions).toHaveLength(0)
    confirmAnswer = true
    await drop(file('etiquettes.json', tags), file('titres.json', [{ id_origine: 1, nouveau: 'Levier du coude' }]))
    expect(toast()).toBe('« etiquettes.json » : étiquette posée sur 2 questions · « titres.json » : aucun titre à changer (1 déjà à jour).')
    expect(stored().find((q) => qName(q) === 'Force et masse')!.tags).toEqual(['papier-b'])
    expect(mem.versions.map((v) => v.note)).toEqual(['Étiquette posée depuis etiquettes.json', 'Étiquette posée depuis etiquettes.json'])
  })

  it('XML illisible : alerte, et l’import redevient possible', async () => {
    const alerts: string[] = []
    vi.stubGlobal('alert', (msg: string) => void alerts.push(msg))
    await start()
    await drop(file('casse.xml', '<pas du xml'))
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatch(/^Import impossible : .*casse\.xml/)
    expect(text(button(c.querySelector('header')!, 'Importer'))).toBe('Importer (XML, JSON)')
  })

  it('aucun fichier utilisable : message, rien d’autre', async () => {
    await start()
    await drop(file('notes.txt', 'x'))
    expect(toast()).toBe('Aucun fichier .xml ou .json à importer.')
  })
})

describe('au lancement', () => {
  it('charge les fichiers de data_prive/ une seule fois tant qu’ils ne changent pas', async () => {
    served.origine = { 'banque.xml': BANK }
    await start()
    expect(rows()).toHaveLength(5)
    expect(toast()).toBe('5 questions importées.')
    expect(JSON.parse(localStorage.getItem('qr.auto')!)).toEqual({ 'banque.xml': `${BANK.length}-1700000000000` })
    await cleanup()
    calls = []
    await start()
    expect(calls.map((x) => x.url)).toEqual(['/api/data-prive'])
    expect(rows()).toHaveLength(5)
  })

  it('banque vide : restaure la dernière sauvegarde (questions, examens, scores) plutôt que les fichiers d’origine', async () => {
    served.origine = { 'banque.xml': quiz(tf('Du fichier d’origine', 'x')) }
    served.sauvegardes = {
      'banque-2026-01-01.xml': quiz(tf('Ancienne', 'x')),
      'banque-2026-01-02.xml': BANK,
      'notes-2026-01-02.json': JSON.stringify({ questions: [], examens: [{ nom: 'Final', questions: [{ nom: 'Force et masse', id_origine: null }, { nom: 'x', id_origine: 2 }] }], difficulte_temps: [{ cle: '1', difficulte: 4, temps_min: 3 }] }),
    }
    await start()
    await until(() => toast().startsWith('Banque restaurée'))
    expect(rows()).toEqual(['Levier du coude', 'Force et masse', 'Unité de force', 'Vitesse moyenne', 'Accélération'])
    expect(toast()).toBe('Banque restaurée depuis la sauvegarde du 2026-01-02 (1 examen).')
    expect([...mem.exams.values()].map((e) => [e.name, e.items.length])).toEqual([['Final', 2]])
    expect(text(row('Levier du coude').querySelector('.score'))).toBe('D4 · 3 min')
    // Les fichiers d'origine sont notés comme déjà lus.
    expect(Object.keys(JSON.parse(localStorage.getItem('qr.auto')!))).toEqual(['banque.xml'])
  })

  it('banque vidée volontairement : repart des fichiers d’origine, pas de la sauvegarde', async () => {
    localStorage.setItem('qr.fresh', '1')
    served.origine = { 'banque.xml': quiz(tf('Du fichier d’origine', 'x')) }
    served.sauvegardes = { 'banque-2026-01-02.xml': BANK }
    await start()
    expect(rows()).toEqual(['Du fichier d’origine'])
    expect(localStorage.getItem('qr.fresh')).toBeNull()
  })
})

describe('sauvegarde automatique', () => {
  it('écrit la banque et les notes quelques secondes après un changement, pas avant, et jamais au simple chargement', async () => {
    seedBank()
    await start()
    vi.useFakeTimers()
    const posts = () => calls.filter((x) => x.method === 'POST')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(posts()).toEqual([])
    expect(c.querySelector('.backup')).toBeNull()

    await openRow('Force et masse')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select('Aucun statut', all('.detail .meta')[1]), 'validee')
      select('Aucun statut', all('.detail .meta')[1])!.dispatchEvent(new Event('change', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(text(c.querySelector('.backup'))).toBe('Modifications à sauvegarder…')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(posts()).toEqual([])
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    expect(posts().map((x) => x.url.replace(/\d{4}-\d{2}-\d{2}/, 'JOUR'))).toEqual(['/api/sauvegarde?name=banque-JOUR.xml', '/api/sauvegarde?name=notes-JOUR.json'])
    expect(posts()[0].body).toContain('Force et masse')
    expect(JSON.parse(posts()[1].body).examens).toEqual([{ nom: 'Intra', questions: [{ nom: 'Levier du coude', id_origine: 1 }, { nom: 'Vitesse moyenne', id_origine: 2 }] }])
    expect(text(c.querySelector('.backup'))).toMatch(/^Sauvegardé à \d\d:\d\d$/)
  })
})
