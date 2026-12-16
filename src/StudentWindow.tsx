// Vue étudiant dans une fenêtre à part : toujours la même fenêtre, qui suit la question choisie
// dans la banque, ou l'examen en cours quand on l'ouvre depuis l'onglet « Examens ». Les deux fenêtres se parlent par un BroadcastChannel ; rien ne quitte le poste.
import { useCallback, useEffect, useRef, useState } from 'react'
import { fileData, loadIntoMemory } from './files'
import { type Question, qName } from './model'
import { points } from './scores'
import { StudentView } from './Student'

const CHANNEL = 'qr-studium-vue-etudiant'
const WINDOW_NAME = 'qr-studium-vue-etudiant'

type Msg =
  | { type: 'pret' } // la fenêtre étudiant vient de s'ouvrir (ou répond à « qui »)
  | { type: 'ferme' } // la fenêtre étudiant se ferme
  | { type: 'qui' } // la banque vient de se (re)charger : y a-t-il une fenêtre étudiant ouverte ?
  | { type: 'question'; q: Question; files: [string, string][] }
  | { type: 'examen'; name: string; questions: Question[]; files: [string, string][] }

/** Un examen à montrer : son nom et ses questions, dans l'ordre. */
export interface ExamContent {
  name: string
  questions: Question[]
}

/** Vrai dans la fenêtre « vue étudiant » (ouverte avec ?vue=etudiant). */
export const isStudentWindow = (): boolean => new URLSearchParams(location.search).get('vue') === 'etudiant'

/** Clés de tous les fichiers intégrés d'une question (images, vidéos), où qu'ils soient dans sa structure. */
export function fileHashes(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => fileHashes(x, out))
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      if (k === 'hash' && typeof x === 'string') out.add(x)
      else fileHashes(x, out)
    }
  return out
}

/**
 * Côté banque : renvoie les fonctions qui ouvrent (ou ramènent au premier plan) la fenêtre étudiant,
 * sur la question sélectionnée ou sur l'examen en cours. Tant qu'elle est ouverte, elle suit ce
 * qu'on lui a demandé en dernier : la question sélectionnée, ou l'examen et ses modifications.
 */
export function useStudentWindow(current: Question | null, exam: ExamContent | null): { openQuestion: () => void; openExam: () => void } {
  const cur = useRef({ current, exam })
  cur.current = { current, exam }
  const chan = useRef<BroadcastChannel | null>(null)
  const alive = useRef(false)
  const mode = useRef<'question' | 'examen'>('question')

  const send = useCallback(() => {
    if (!alive.current) return
    const { current: q, exam: e } = cur.current
    const pack = (v: unknown) => [...fileHashes(v)].map((h): [string, string] => [h, fileData(h)]).filter(([, d]) => d)
    if (mode.current === 'examen' && e) chan.current?.postMessage({ type: 'examen', name: e.name, questions: e.questions, files: pack(e.questions) } satisfies Msg)
    else if (mode.current === 'question' && q) chan.current?.postMessage({ type: 'question', q, files: pack(q) } satisfies Msg)
  }, [])

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const c = new BroadcastChannel(CHANNEL)
    chan.current = c
    c.onmessage = (e: MessageEvent<Msg>) => {
      if (e.data?.type === 'pret') {
        alive.current = true
        send()
      } else if (e.data?.type === 'ferme') alive.current = false
    }
    c.postMessage({ type: 'qui' } satisfies Msg)
    return () => {
      c.close()
      chan.current = null
    }
  }, [send])

  // La fenêtre suit la sélection et les modifications enregistrées.
  useEffect(send, [current, exam, send])

  const open = useCallback(
    (m: 'question' | 'examen') => {
      mode.current = m
      // Même nom de fenêtre à chaque fois : le navigateur réutilise celle qui est déjà ouverte.
      const w = window.open('', WINDOW_NAME, 'popup,width=920,height=820')
      if (!w) return
      if (w.location.href === 'about:blank') w.location.href = location.pathname + '?vue=etudiant'
      else send()
      w.focus()
    },
    [send],
  )
  const openQuestion = useCallback(() => open('question'), [open])
  const openExam = useCallback(() => open('examen'), [open])
  return { openQuestion, openExam }
}

/** Contenu de la fenêtre étudiant. */
export function StudentWindow() {
  const [shown, setShown] = useState<{ q: Question } | ExamContent | null>(null)

  useEffect(() => {
    const c = new BroadcastChannel(CHANNEL)
    c.onmessage = (e: MessageEvent<Msg>) => {
      const m = e.data
      if (m?.type === 'question') {
        loadIntoMemory(m.files)
        setShown({ q: m.q })
      } else if (m?.type === 'examen') {
        loadIntoMemory(m.files)
        setShown({ name: m.name, questions: m.questions })
      } else if (m?.type === 'qui') c.postMessage({ type: 'pret' } satisfies Msg)
    }
    c.postMessage({ type: 'pret' } satisfies Msg)
    const bye = () => c.postMessage({ type: 'ferme' } satisfies Msg)
    window.addEventListener('pagehide', bye)
    return () => {
      window.removeEventListener('pagehide', bye)
      c.close()
    }
  }, [])

  const title = !shown ? '' : 'q' in shown ? qName(shown.q) : shown.name
  useEffect(() => {
    document.title = title ? 'Vue étudiant – ' + title : 'Vue étudiant – QR StudiUM'
  }, [title])

  if (!shown) return <div className="stu-window"><p className="hint">Choisissez une question dans la banque : elle s’affichera ici, telle que l’étudiant la voit.</p></div>
  if ('q' in shown)
    return (
      <div className="stu-window">
        <h1>{title}</h1>
        <StudentView key={shown.q.id + ':' + shown.q.meta.modified} q={shown.q} />
      </div>
    )

  // Examen : toutes les questions à la suite ; les descriptions ne sont pas numérotées.
  let n = 0
  const noted = shown.questions.filter((q) => q.type !== 'description')
  const total = noted.reduce((s, q) => s + points(q), 0)
  return (
    <div className="stu-window">
      <h1>
        {title} — {noted.length} question{noted.length > 1 ? 's' : ''} · {+total.toFixed(2)} point{total > 1 ? 's' : ''}
      </h1>
      {shown.questions.map((q) => (
        <div key={q.id + ':' + q.meta.modified} className="stu-exam-q">
          <StudentView q={q} number={q.type === 'description' ? n : ++n} />
        </div>
      ))}
      {!shown.questions.length && <p className="hint">Cet examen ne contient encore aucune question.</p>}
    </div>
  )
}
