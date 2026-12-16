// Mécanique de l'écran principal, sortie de App.tsx : colonnes réglables, message en bas d'écran,
// chargement au lancement, sauvegarde automatique, raccourcis clavier et filtres de la liste.
import { type RefObject, useEffect, useRef, useState } from 'react'
import type { Filters } from './bankView'
import { fileData } from './files'
import { type Exam, type Question, qName } from './model'
import { serializeBank } from './moodleXml'
import { backupNotes } from './report'
import { parseScores } from './scores'
import type { Bank } from './store'

const AUTO_KEY = 'qr.auto'
/** Posée quand la banque vient d'être vidée volontairement : au prochain lancement, on ne restaure pas la sauvegarde. */
export const FRESH_KEY = 'qr.fresh'

// ---- Colonnes ----

// Largeurs des colonnes, réglables à la souris et mémorisées d'un lancement à l'autre.
const COLS_KEY = 'qr.cols'
const COLS = { side: { def: 240, min: 130, max: 520 }, list: { def: 380, min: 220, max: 900 }, claude: { def: 440, min: 320, max: 1000 } }
export type Col = keyof typeof COLS
const defaultCols = (): Record<Col, number> => ({ side: COLS.side.def, list: COLS.list.def, claude: COLS.claude.def })

/**
 * Largeurs des trois colonnes (variables CSS --w-side, --w-list, --w-claude). Rend `grip`, qui donne les
 * propriétés de la poignée d'une colonne. `claudeOpen` : le panneau Claude prend de la place quand il est ouvert.
 */
export function useColumns(claudeOpen: boolean) {
  const [cols, setCols] = useState<Record<Col, number>>(() => {
    try {
      return { ...defaultCols(), ...JSON.parse(localStorage.getItem(COLS_KEY) ?? '{}') }
    } catch {
      return defaultCols()
    }
  })
  useEffect(() => {
    for (const k of Object.keys(COLS) as Col[]) document.documentElement.style.setProperty('--w-' + k, cols[k] + 'px')
  }, [cols])
  const keepCols = (c: Record<Col, number>) => {
    try {
      localStorage.setItem(COLS_KEY, JSON.stringify(c))
    } catch {
      /* largeurs non mémorisées */
    }
  }
  /** Poignée d'une colonne : glisser pour élargir ou rétrécir, double-clic pour la largeur d'origine. */
  const grip = (col: Col, dir: 1 | -1) => ({
    title: 'Glisser pour élargir ou rétrécir · double-clic : largeur d’origine',
    onDoubleClick: () => {
      const next = { ...cols, [col]: COLS[col].def }
      setCols(next)
      keepCols(next)
    },
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault()
      const handle = e.currentTarget
      const x0 = e.clientX
      const w0 = cols[col]
      let last = cols
      handle.setPointerCapture(e.pointerId)
      handle.classList.add('drag')
      document.body.classList.add('resizing')
      const move = (ev: PointerEvent) => {
        // La dernière colonne garde toujours une largeur utilisable.
        const room = window.innerWidth - 260 - (col === 'claude' ? 300 : (claudeOpen ? cols.claude : 0) + (col === 'side' ? cols.list : cols.side))
        const w = Math.round(Math.max(COLS[col].min, Math.min(COLS[col].max, room, w0 + dir * (ev.clientX - x0))))
        last = { ...cols, [col]: w }
        setCols(last)
      }
      const up = () => {
        handle.removeEventListener('pointermove', move)
        handle.removeEventListener('pointerup', up)
        handle.removeEventListener('pointercancel', up)
        handle.classList.remove('drag')
        document.body.classList.remove('resizing')
        keepCols(last)
      }
      handle.addEventListener('pointermove', move)
      handle.addEventListener('pointerup', up)
      handle.addEventListener('pointercancel', up)
    },
  })
  return grip
}

// ---- Message en bas d'écran ----

export type Say = (msg: string, onUndo?: () => void) => void

export function useToast() {
  const [toast, setToast] = useState('')
  const [undo, setUndo] = useState<(() => void) | null>(null)
  const toastTimer = useRef(0)
  /** Message en bas d'écran ; avec `onUndo`, il reste plus longtemps et propose « Annuler ». */
  const say: Say = (msg, onUndo) => {
    clearTimeout(toastTimer.current)
    setToast(msg)
    setUndo(onUndo ? () => onUndo : null)
    toastTimer.current = window.setTimeout(() => {
      setToast('')
      setUndo(null)
    }, onUndo ? 15000 : 5000)
  }
  /** Lance l'annulation proposée par le message (une seule fois). */
  const runUndo = () => {
    const fn = undo
    setUndo(null)
    fn?.()
  }
  return { toast, canUndo: !!undo, say, runUndo }
}

// ---- Chargement au lancement ----

/**
 * Au lancement : charge les fichiers .xml et .json posés dans data_prive/ (nouveaux ou modifiés) ; si la banque
 * est vide, restaure d'abord la dernière sauvegarde. Ne s'exécute qu'une fois, quand la banque est chargée.
 */
export function useStartupLoad(bank: Bank, o: { importFiles: (files: File[]) => Promise<void>; say: Say; setBusy: (busy: boolean) => void }) {
  const { questions } = bank
  const { importFiles, say, setBusy } = o
  const autoLoaded = useRef(false)
  useEffect(() => {
    if (!bank.loaded || autoLoaded.current) return
    autoLoaded.current = true
    ;(async () => {
      try {
        const list: { name: string; size: number; mtime: number }[] = await (await fetch('/api/data-prive')).json()
        const remember = () => {
          try {
            localStorage.setItem(AUTO_KEY, JSON.stringify(Object.fromEntries(list.map((f) => [f.name, `${f.size}-${f.mtime}`]))))
          } catch {
            /* les fichiers seront simplement relus au prochain lancement */
          }
        }
        // Banque vide (autre navigateur, données du site effacées) : la dernière sauvegarde passe avant
        // les fichiers d'origine, sauf si la banque vient d'être vidée volontairement.
        let fresh = false
        try {
          fresh = localStorage.getItem(FRESH_KEY) === '1'
          localStorage.removeItem(FRESH_KEY)
        } catch {
          /* pas de préférence mémorisée */
        }
        if (!questions.length && !fresh) {
          const saves: { name: string }[] = await (await fetch('/api/data-prive?dossier=sauvegardes')).json()
          const latest = saves.map((f) => f.name).filter((n) => n.startsWith('banque-')).sort().pop()
          if (latest) {
            const day = latest.slice(7, 17)
            const get = async (name: string) => {
              const r = await fetch('/api/data-prive?dossier=sauvegardes&name=' + name)
              return r.ok ? new File([await r.blob()], name) : null
            }
            setBusy(true)
            say(`Restauration de la sauvegarde du ${day}…`)
            const notes = saves.some((f) => f.name === `notes-${day}.json`) ? await get(`notes-${day}.json`) : null
            const xml = await get(latest)
            if (xml) {
              await importFiles(notes ? [xml, notes] : [xml])
              let exams = 0
              if (notes) {
                try {
                  const saved = JSON.parse(await notes.text())
                  exams = await bank.restoreExams(saved.examens ?? [])
                  const scores = parseScores(JSON.stringify(saved.difficulte_temps ?? null))
                  if (scores) await bank.importScores(scores)
                } catch {
                  /* fichier de notes sans examens */
                }
              }
              // Les fichiers d'origine sont déjà contenus dans la sauvegarde : inutile de les réimporter.
              remember()
              say(`Banque restaurée depuis la sauvegarde du ${day}` + (exams ? ` (${exams} examen${exams > 1 ? 's' : ''}).` : '.'))
              return
            }
          }
        }
        let seen: Record<string, string> = {}
        try {
          seen = JSON.parse(localStorage.getItem(AUTO_KEY) ?? '{}')
        } catch {
          /* aucun fichier mémorisé */
        }
        // Une banque vide recharge tout, même si les fichiers n'ont pas changé.
        const todo = list.filter((f) => !questions.length || seen[f.name] !== `${f.size}-${f.mtime}`)
        if (!todo.length) return
        setBusy(true)
        say(`Chargement de ${todo.map((f) => f.name).join(', ')}…`)
        const files: File[] = []
        for (const f of todo) {
          const r = await fetch('/api/data-prive?name=' + encodeURIComponent(f.name))
          if (r.ok) files.push(new File([await r.blob()], f.name))
        }
        await importFiles(files)
        for (const f of todo) seen[f.name] = `${f.size}-${f.mtime}`
        try {
          localStorage.setItem(AUTO_KEY, JSON.stringify(seen))
        } catch {
          /* les fichiers seront simplement relus au prochain lancement */
        }
      } catch {
        // Pas de dossier data_prive/ accessible (version compilée, par exemple) : import manuel.
        setBusy(false)
      }
    })()
  }, [bank.loaded])
}

// ---- Sauvegarde automatique ----

/**
 * Sauvegarde automatique dans data_prive/sauvegardes/ (quelques secondes après chaque changement).
 * Rend l'état à afficher : '' (rien), 'pending', 'saving', 'error', ou l'heure « hh:mm » de la dernière sauvegarde.
 */
export function useAutoBackup(bank: Bank): string {
  const { questions, categories, exams, reports } = bank
  const [backup, setBackup] = useState('')
  const saved = useRef<{ q: Question[] | null; e: Exam[] }>({ q: null, e: [] })
  useEffect(() => {
    if (!bank.loaded) return
    if (saved.current.q === null) {
      saved.current = { q: questions, e: exams }
      return
    }
    // Une banque vide n'écrase jamais une sauvegarde existante.
    if (!questions.length || (saved.current.q === questions && saved.current.e === exams)) return
    setBackup('pending')
    const timer = setTimeout(async () => {
      setBackup('saving')
      const now = new Date()
      const p = (n: number) => String(n).padStart(2, '0')
      const day = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
      const post = async (name: string, body: string) => {
        const r = await fetch('/api/sauvegarde?name=' + name, { method: 'POST', body: new Blob([body]) })
        if (!r.ok) throw new Error(String(r.status))
      }
      try {
        if (saved.current.q !== questions) await post(`banque-${day}.xml`, serializeBank(questions, categories, fileData))
        await post(`notes-${day}.json`, backupNotes(reports[0], questions, exams, qName))
        saved.current = { q: questions, e: exams }
        setBackup(`${p(now.getHours())}:${p(now.getMinutes())}`)
      } catch {
        setBackup('error')
      }
    }, 6000)
    return () => clearTimeout(timer)
  }, [bank.loaded, questions, exams])
  return backup
}

// ---- Clavier ----

// Une case à cocher ne bloque pas les raccourcis clavier.
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && !(t instanceof HTMLInputElement && t.type === 'checkbox') && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

/**
 * Raccourcis de la banque : ↑ ↓ (ou k j) parcourent la liste affichée, e modifie, a ajoute à l'examen, / va à la recherche.
 * Inactifs (`active` faux) hors de la banque ou pendant une modification, et tant qu'on tape dans un champ.
 */
export function useBankKeys(o: { active: boolean; list: Question[]; sel: string | null; current: Question | null; select: (id: string) => void; edit: () => void; toggleExam: (q: Question) => void; search: RefObject<HTMLInputElement | null> }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!o.active || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
      const i = o.list.findIndex((q) => q.id === o.sel)
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault()
        const n = o.list[Math.min(i + 1, o.list.length - 1)]
        if (n) o.select(n.id)
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault()
        const n = o.list[Math.max(i - 1, 0)]
        if (n) o.select(n.id)
      } else if (e.key === 'e' && o.current) {
        e.preventDefault()
        o.edit()
      } else if (e.key === 'a' && o.current) o.toggleExam(o.current)
      else if (e.key === '/') {
        e.preventDefault()
        o.search.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
}

// ---- Filtres ----

const NO_FILTER: Filters = { query: '', type: '', status: '', issues: false, proposal: false, difficulty: '', level: '', pertinence: '', direction: '', category: null }

/** Filtres de la liste de la banque : recherche, catégorie et listes de la colonne de gauche. */
export function useFilters() {
  const [filters, setFilters] = useState<Filters>(NO_FILTER)
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters((f) => ({ ...f, [key]: value }))
  /**
   * Lève les filtres qui pourraient cacher une question qu'on vient d'ouvrir ou d'ajouter : recherche, catégorie,
   * type, statut, alertes, direction et pertinence. Niveau, difficulté et « distracteurs proposés » restent en place.
   */
  const clear = () => setFilters((f) => ({ ...f, query: '', category: null, type: '', status: '', issues: false, direction: '', pertinence: '' }))
  return { filters, set, clear }
}
