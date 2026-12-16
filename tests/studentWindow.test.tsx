// Fenêtre « vue étudiant » : protocole BroadcastChannel entre la banque (useStudentWindow) et la fenêtre (StudentWindow).
import { act, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileData, loadIntoMemory } from '../src/files'
import { type Question, getText } from '../src/model'
import { parseMoodleXml } from '../src/moodleXml'
import { type ExamContent, StudentWindow, fileHashes, isStudentWindow, useStudentWindow } from '../src/StudentWindow'
import { cleanup, clickButton, flush, mount, text } from './helpers/dom'

const CHANNEL = 'qr-studium-vue-etudiant'

/** BroadcastChannel en mémoire : un message va à toutes les autres instances ouvertes du même nom, de façon asynchrone. */
class FakeChannel {
  static open = new Set<FakeChannel>()
  static log: { from: FakeChannel; data: any }[] = []
  onmessage: ((e: MessageEvent) => void) | null = null
  closed = false
  constructor(public name: string) {
    FakeChannel.open.add(this)
  }
  postMessage(data: unknown) {
    if (this.closed) throw new Error('canal fermé')
    FakeChannel.log.push({ from: this, data })
    const copy = structuredClone(data)
    for (const c of FakeChannel.open)
      if (c !== this && c.name === this.name)
        queueMicrotask(() => {
          if (!c.closed) c.onmessage?.({ data: copy } as MessageEvent)
        })
  }
  close() {
    this.closed = true
    FakeChannel.open.delete(this)
  }
}

/** Côté « test » : un canal qui joue le rôle de l'autre fenêtre et note ce qu'il reçoit. */
function peer() {
  const c = new FakeChannel(CHANNEL)
  const got: any[] = []
  c.onmessage = (e) => got.push(e.data)
  return {
    got,
    of: (type: string) => got.filter((m) => m.type === type),
    send: async (data: unknown) => {
      c.postMessage(data)
      await flush()
    },
    close: () => c.close(),
  }
}

const cd = (s: string) => `<![CDATA[${s}]]>`
function question(type: string, name: string, body: string): Question {
  return parseMoodleXml(`<quiz><question type="${type}"><name><text>${name}</text></name>${body}</question></quiz>`, 'test.xml').questions[0]
}
const ans = (f: number, t: string) => `<answer fraction="${f}" format="html"><text>${cd(t)}</text></answer>`
const mc = (name: string, grade = 1) => question('multichoice', name, `<questiontext format="html"><text>${cd('<p>Énoncé ' + name + '</p>')}</text></questiontext><defaultgrade>${grade}</defaultgrade><single>true</single>` + ans(100, 'Bon') + ans(0, 'Mauvais'))
const desc = (name: string) => question('description', name, `<questiontext format="html"><text>${cd('Intro ' + name)}</text></questiontext><defaultgrade>0</defaultgrade>`)

/** Question avec une image intégrée (le fichier est connu du magasin, comme après un import). */
function withImage(data: string): Question {
  const xml = `<quiz><question type="description"><name><text>Image</text></name><questiontext format="html"><text>${cd('<img src="@@PLUGINFILE@@/a.png">')}</text><file name="a.png" path="/" encoding="base64">${data}</file></questiontext></question></quiz>`
  const bank = parseMoodleXml(xml, 'img.xml')
  loadIntoMemory(bank.files)
  return bank.questions[0]
}

// ---- Hôte du hook côté banque ----

type Api = ReturnType<typeof useStudentWindow>
function Bank({ current, exam, api }: { current: Question | null; exam: ExamContent | null; api: { current?: Api } }) {
  const r = useStudentWindow(current, exam)
  useEffect(() => {
    api.current = r
  })
  return null
}

function fakePopup(href = 'about:blank') {
  return { location: { href }, focus: vi.fn() }
}

let open: ReturnType<typeof vi.fn>
beforeEach(() => {
  FakeChannel.open.clear()
  FakeChannel.log = []
  vi.stubGlobal('BroadcastChannel', FakeChannel)
  open = vi.fn(() => fakePopup())
  vi.stubGlobal('open', open)
})
afterEach(async () => {
  await cleanup()
  vi.unstubAllGlobals()
  history.replaceState(null, '', '/')
})

describe('fileHashes', () => {
  it('trouve toutes les clés « hash » imbriquées, sans doublon', () => {
    const v = { a: { hash: 'h1' }, b: [{ hash: 'h2' }, { files: [{ hash: 'h1' }, { hash: 'h3', name: 'x' }] }], hash: 'h4' }
    expect([...fileHashes(v)].sort()).toEqual(['h1', 'h2', 'h3', 'h4'])
  })

  it('ignore les valeurs « hash » qui ne sont pas des chaînes et les valeurs simples', () => {
    expect([...fileHashes({ hash: 3, x: null, y: 'hash', z: [1, 'a'] })]).toEqual([])
    expect([...fileHashes(null)]).toEqual([])
  })

  it('sur une vraie question : la clé du fichier de l’énoncé', () => {
    const q = withImage('QUJD')
    expect([...fileHashes(q)]).toEqual([getText(q, 'questiontext')!.files[0].hash])
  })
})

describe('isStudentWindow', () => {
  it('vrai seulement avec ?vue=etudiant', () => {
    history.replaceState(null, '', '/')
    expect(isStudentWindow()).toBe(false)
    history.replaceState(null, '', '/?vue=etudiant')
    expect(isStudentWindow()).toBe(true)
    history.replaceState(null, '', '/?vue=autre')
    expect(isStudentWindow()).toBe(false)
  })
})

describe('useStudentWindow (côté banque)', () => {
  it('demande « qui » à l’ouverture de la banque', async () => {
    const p = peer()
    await mount(<Bank current={mc('A')} exam={null} api={{}} />)
    await flush()
    expect(p.got).toEqual([{ type: 'qui' }])
  })

  it('n’envoie rien tant qu’aucune fenêtre n’a dit « prêt »', async () => {
    const p = peer()
    const api = {}
    const m = await mount(<Bank current={mc('A')} exam={null} api={api} />)
    await m.rerender(<Bank current={mc('B')} exam={null} api={api} />)
    await flush()
    expect(p.of('question')).toHaveLength(0)
  })

  it('après « prêt » : envoie la question sélectionnée, puis suit la sélection', async () => {
    const p = peer()
    const api = {}
    const a = mc('A')
    const m = await mount(<Bank current={a} exam={null} api={api} />)
    await p.send({ type: 'pret' })
    expect(p.of('question')).toHaveLength(1)
    expect(p.of('question')[0].q.id).toBe(a.id)
    const b = mc('B')
    await m.rerender(<Bank current={b} exam={null} api={api} />)
    await flush()
    expect(p.of('question').map((x) => x.q.id)).toEqual([a.id, b.id])
  })

  it('n’envoie rien sans question sélectionnée', async () => {
    const p = peer()
    await mount(<Bank current={null} exam={null} api={{}} />)
    await p.send({ type: 'pret' })
    expect(p.of('question')).toHaveLength(0)
  })

  it('après « fermé » : n’envoie plus rien', async () => {
    const p = peer()
    const api = {}
    const m = await mount(<Bank current={mc('A')} exam={null} api={api} />)
    await p.send({ type: 'pret' })
    await p.send({ type: 'ferme' })
    await m.rerender(<Bank current={mc('B')} exam={null} api={api} />)
    await flush()
    expect(p.of('question')).toHaveLength(1)
  })

  it('transmet les fichiers intégrés référencés, et seulement ceux dont on a le contenu', async () => {
    const p = peer()
    const q = withImage('SU1BR0U=')
    const hash = [...fileHashes(q)][0]
    const ghost = mc('Fantôme')
    ;(ghost.answers[0].rt.files as unknown[]).push({ name: 'x.png', path: '/', encoding: 'base64', hash: 'inconnu-du-magasin' })
    const api = {}
    const m = await mount(<Bank current={q} exam={null} api={api} />)
    await p.send({ type: 'pret' })
    expect(p.of('question')[0].files).toEqual([[hash, 'SU1BR0U=']])
    await m.rerender(<Bank current={ghost} exam={null} api={api} />)
    await flush()
    expect(p.of('question')[1].files).toEqual([])
  })

  it('openQuestion : ouvre la fenêtre nommée sur ?vue=etudiant puis la met au premier plan', async () => {
    const popup = fakePopup()
    open.mockReturnValue(popup)
    const api: { current?: Api } = {}
    await mount(<Bank current={mc('A')} exam={null} api={api} />)
    await act(async () => api.current!.openQuestion())
    expect(open).toHaveBeenCalledWith('', 'qr-studium-vue-etudiant', expect.stringContaining('popup'))
    expect(popup.location.href).toBe(location.pathname + '?vue=etudiant')
    expect(popup.focus).toHaveBeenCalled()
  })

  it('fenêtre bloquée (window.open renvoie null) : aucune erreur', async () => {
    open.mockReturnValue(null)
    const api: { current?: Api } = {}
    await mount(<Bank current={mc('A')} exam={null} api={api} />)
    await act(async () => api.current!.openQuestion())
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('openExam : après « prêt », envoie l’examen entier avec ses fichiers, puis ses modifications', async () => {
    const p = peer()
    const img = withImage('RVhBTQ==')
    const exam: ExamContent = { name: 'Intra', questions: [mc('A'), img] }
    const api: { current?: Api } = {}
    const m = await mount(<Bank current={mc('Sélection')} exam={exam} api={api} />)
    await act(async () => api.current!.openExam())
    await p.send({ type: 'pret' })
    expect(p.of('question')).toHaveLength(0)
    const sent = p.of('examen')
    expect(sent).toHaveLength(1)
    expect(sent[0].name).toBe('Intra')
    expect(sent[0].questions.map((q: Question) => q.id)).toEqual(exam.questions.map((q) => q.id))
    expect(sent[0].files).toEqual([[[...fileHashes(img)][0], 'RVhBTQ==']])
    // En mode examen, la fenêtre ignore la question sélectionnée et suit l'examen modifié.
    const exam2 = { ...exam, name: 'Intra v2' }
    await m.rerender(<Bank current={mc('Autre')} exam={exam2} api={api} />)
    await flush()
    expect(p.of('question')).toHaveLength(0)
    expect(p.of('examen').map((x) => x.name)).toEqual(['Intra', 'Intra v2'])
  })

  it('mode examen sans examen : n’envoie rien', async () => {
    const p = peer()
    const api: { current?: Api } = {}
    await mount(<Bank current={mc('A')} exam={null} api={api} />)
    await act(async () => api.current!.openExam())
    await p.send({ type: 'pret' })
    expect(p.got.filter((m) => m.type === 'examen' || m.type === 'question')).toHaveLength(0)
  })

  it('fenêtre déjà ouverte : rouvrir renvoie aussitôt le contenu du mode demandé', async () => {
    const p = peer()
    const api: { current?: Api } = {}
    const exam: ExamContent = { name: 'Final', questions: [mc('A')] }
    await mount(<Bank current={mc('Q')} exam={exam} api={api} />)
    await p.send({ type: 'pret' })
    expect(p.got.filter((m) => m.type !== 'qui').map((m) => m.type)).toEqual(['question'])
    const popup = fakePopup('http://localhost/?vue=etudiant')
    open.mockReturnValue(popup)
    await act(async () => api.current!.openExam())
    await flush()
    expect(popup.location.href).toBe('http://localhost/?vue=etudiant')
    expect(p.got.filter((m) => m.type !== 'qui').map((m) => m.type)).toEqual(['question', 'examen'])
    await act(async () => api.current!.openQuestion())
    await flush()
    expect(p.got.filter((m) => m.type !== 'qui').map((m) => m.type)).toEqual(['question', 'examen', 'question'])
  })

  it('ferme son canal au démontage', async () => {
    const m = await mount(<Bank current={mc('A')} exam={null} api={{}} />)
    expect(FakeChannel.open.size).toBe(1)
    await m.unmount()
    expect(FakeChannel.open.size).toBe(0)
  })

  it('sans BroadcastChannel : pas d’erreur, la fenêtre s’ouvre quand même', async () => {
    vi.stubGlobal('BroadcastChannel', undefined)
    const api: { current?: Api } = {}
    await mount(<Bank current={mc('A')} exam={null} api={api} />)
    await act(async () => api.current!.openQuestion())
    expect(open).toHaveBeenCalled()
  })
})

describe('StudentWindow (fenêtre étudiant)', () => {
  it('au départ : invite à choisir une question, titre par défaut, annonce « prêt »', async () => {
    const p = peer()
    const { container } = await mount(<StudentWindow />)
    await flush()
    expect(text(container)).toContain('Choisissez une question dans la banque')
    expect(document.title).toBe('Vue étudiant – QR StudiUM')
    expect(p.got).toEqual([{ type: 'pret' }])
  })

  it('répond « prêt » quand la banque demande « qui »', async () => {
    const p = peer()
    await mount(<StudentWindow />)
    await flush()
    await p.send({ type: 'qui' })
    expect(p.of('pret')).toHaveLength(2)
  })

  it('affiche la question reçue, met à jour le titre et charge ses fichiers', async () => {
    const p = peer()
    const { container } = await mount(<StudentWindow />)
    const q = mc('Unité de force', 2)
    await p.send({ type: 'question', q, files: [['hash-test-fenetre', 'Q09OVEVOVQ==']] })
    expect(text(container.querySelector('h1'))).toBe('Unité de force')
    expect(document.title).toBe('Vue étudiant – Unité de force')
    expect(text(container.querySelector('.stu-grade'))).toBe('Noté sur 2,00')
    expect(text(container)).toContain('Énoncé Unité de force')
    expect(fileData('hash-test-fenetre')).toBe('Q09OVEVOVQ==')
  })

  it('une nouvelle version de la question repart d’une tentative vierge', async () => {
    const p = peer()
    const { container } = await mount(<StudentWindow />)
    const q = mc('A')
    await p.send({ type: 'question', q, files: [] })
    await clickButton(container, 'Vérifier')
    expect(text(container.querySelector('.stu-state'))).toBe('Non répondue')
    await p.send({ type: 'question', q: { ...q, meta: { ...q.meta, modified: q.meta.modified + 1 } }, files: [] })
    expect(text(container.querySelector('.stu-state'))).toBe('Pas encore répondu')
  })

  it('examen : questions numérotées à la suite, descriptions non numérotées, total des points', async () => {
    const p = peer()
    const { container } = await mount(<StudentWindow />)
    const questions = [desc('Consignes'), mc('A', 2), desc('Partie 2'), mc('B', 1.5)]
    await p.send({ type: 'examen', name: 'Intra H26', questions, files: [] })
    expect(text(container.querySelector('h1'))).toBe('Intra H26 — 2 questions · 3.5 points')
    expect(document.title).toBe('Vue étudiant – Intra H26')
    const blocks = [...container.querySelectorAll('.stu-exam-q')]
    expect(blocks).toHaveLength(4)
    expect(blocks.map((b) => text(b.querySelector('.stu-no')))).toEqual(['Description', 'Question 1', 'Description', 'Question 2'])
  })

  it('examen d’une seule question à 1 point : singulier', async () => {
    const p = peer()
    const { container } = await mount(<StudentWindow />)
    await p.send({ type: 'examen', name: 'Quiz', questions: [mc('A', 1)], files: [] })
    expect(text(container.querySelector('h1'))).toBe('Quiz — 1 question · 1 point')
  })

  it('examen vide : message d’information', async () => {
    const p = peer()
    const { container } = await mount(<StudentWindow />)
    await p.send({ type: 'examen', name: 'Vide', questions: [], files: [] })
    expect(text(container.querySelector('h1'))).toBe('Vide — 0 question · 0 point')
    expect(text(container)).toContain('Cet examen ne contient encore aucune question.')
  })

  it('annonce « fermé » quand la page se ferme, et ferme son canal au démontage', async () => {
    const p = peer()
    const m = await mount(<StudentWindow />)
    await act(async () => void window.dispatchEvent(new Event('pagehide')))
    await flush()
    expect(p.of('ferme')).toHaveLength(1)
    await m.unmount()
    expect(FakeChannel.open.size).toBe(1) // il ne reste que le canal du test
  })
})

describe('Banque + fenêtre étudiant ensemble', () => {
  it('la fenêtre suit la question sélectionnée puis bascule sur l’examen', async () => {
    const api: { current?: Api } = {}
    const a = mc('Question A')
    const exam: ExamContent = { name: 'Examen final', questions: [mc('E1'), mc('E2')] }
    const bank = await mount(<Bank current={a} exam={exam} api={api} />)
    await act(async () => api.current!.openQuestion())
    const win = await mount(<StudentWindow />)
    await flush()
    await flush()
    expect(text(win.container.querySelector('h1'))).toBe('Question A')

    await bank.rerender(<Bank current={mc('Question B')} exam={exam} api={api} />)
    await flush()
    await flush()
    expect(text(win.container.querySelector('h1'))).toBe('Question B')

    open.mockReturnValue(fakePopup('http://localhost/?vue=etudiant'))
    await act(async () => api.current!.openExam())
    await flush()
    await flush()
    expect(text(win.container.querySelector('h1'))).toBe('Examen final — 2 questions · 2 points')
  })

  it('une banque rechargée retrouve la fenêtre déjà ouverte grâce à « qui »', async () => {
    const win = await mount(<StudentWindow />)
    await flush()
    await mount(<Bank current={mc('Rechargée')} exam={null} api={{}} />)
    await flush()
    await flush()
    await flush()
    expect(text(win.container.querySelector('h1'))).toBe('Rechargée')
  })
})
