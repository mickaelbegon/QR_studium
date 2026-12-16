// Notation de la vue étudiant et « meilleure réponse » de chaque type de question.
// Fonctions pures (aucun accès au DOM) : la vue lit les champs, puis demande ici la note ou la valeur à y mettre.
import type { ClozePart } from './cloze'
import { type DragBox, dragBoxes } from './dragbox'
import { type Answer, type Question, type SubQuestion, getProp, plain } from './model'
import { getUnits, unitChoice, unitMode } from './units'

const toNumber = (s: string) => parseFloat(s.trim().replace(',', '.'))
const frac = (a: Answer) => parseFloat(a.fraction) || 0

/** Réponse courte : « * » remplace n'importe quelle suite de caractères ; la casse ne compte que si la question le demande. */
export function textMatches(pattern: string, given: string, caseSensitive = false): boolean {
  const re = pattern.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  return new RegExp('^' + re + '$', caseSensitive ? '' : 'i').test(given.trim())
}

// ---- Choix multiple, vrai/faux, appariement, réponse courte ----

/** Somme des fractions des réponses cochées (`picked` : leurs clés `k`), bornée entre 0 et 1. */
export function gradeChoice(answers: Answer[], picked: ReadonlySet<string>): { fraction: number; answered: boolean } {
  const chosen = answers.filter((a) => picked.has(a.k))
  const sum = chosen.reduce((s, a) => s + frac(a), 0) / 100
  return { fraction: Math.max(0, Math.min(1, sum)), answered: chosen.length > 0 }
}

/** Part des lignes bien appariées (`pairs` : clé de la ligne → réponse choisie). */
export function gradeMatching(rows: SubQuestion[], pairs: Record<string, string>): { fraction: number; answered: boolean } {
  return { fraction: rows.length ? rows.filter((s) => pairs[s.k] === s.answer.trim()).length / rows.length : 0, answered: rows.some((s) => pairs[s.k]) }
}

/** Fraction (0 à 1) de la première réponse acceptée ; `<usecase>1</usecase>` rend la comparaison sensible à la casse. */
export function gradeShortAnswer(q: Question, typed: string): number {
  const caseSensitive = getProp(q, 'usecase') === '1'
  return (parseFloat(q.answers.find((a) => textMatches(a.rt.text, typed, caseSensitive))?.fraction ?? '0') || 0) / 100
}

// ---- Cloze ----

/** Ce que l'étudiant a mis dans un trou : texte tapé, option choisie dans un menu (rang, '' si aucune), ou rangs cochés. */
export type ClozeGiven = { field: 'text'; value: string } | { field: 'menu'; value: string } | { field: 'boxes'; values: number[] }

export interface ClozeGrade {
  /** Entre 0 et 1. */
  fraction: number
  answered: boolean
  feedback: string
}

const NO_ANSWER: ClozeGrade = { fraction: 0, answered: false, feedback: '' }

/** Note un trou ; `given` absent : le champ n'existe pas dans la page. */
export function gradeClozePart(p: ClozePart, given: ClozeGiven | null): ClozeGrade {
  if (!given) return NO_ANSWER
  if (given.field === 'text') {
    const v = given.value
    if (!v.trim()) return NO_ANSWER
    const hit = p.options.find((o) => {
      if (p.kind !== 'nm') return textMatches(o.text, v, p.caseSensitive)
      const [val, tol] = o.text.split(':')
      return o.text.trim() === '*' || Math.abs(toNumber(v) - toNumber(val)) <= (parseFloat(tol ?? '0') || 0) + 1e-9
    })
    return { fraction: (hit?.fraction ?? 0) / 100, answered: true, feedback: hit?.feedback ?? '' }
  }
  if (given.field === 'menu') {
    const o = p.options[+given.value]
    return given.value === '' || !o ? NO_ANSWER : { fraction: o.fraction / 100, answered: true, feedback: o.feedback }
  }
  const picked = given.values.map((k) => p.options[k]).filter(Boolean)
  const sum = picked.reduce((s, o) => s + o.fraction, 0) / 100
  return { fraction: Math.max(0, Math.min(1, sum)), answered: picked.length > 0, feedback: picked.map((o) => o.feedback).filter(Boolean).join(' ') }
}

/** Note d'un cloze : moyenne des trous pondérée par leur poids. */
export function clozeFraction(parts: ClozePart[], grades: ClozeGrade[]): number {
  let got = 0
  let total = 0
  parts.forEach((p, i) => {
    got += (grades[i]?.fraction ?? 0) * p.weight
    total += p.weight
  })
  return total ? got / total : 0
}

/** Réponses à 100 % d'un trou, en texte brut (pour l'infobulle « Réponse attendue »). */
export const clozeExpected = (p: ClozePart): string[] => p.options.filter((o) => o.fraction >= 100).map((o) => plain(o.text))

/**
 * Meilleure réponse d'un trou : `index` est l'option la mieux notée, `text` ce qu'il faut taper dans un champ
 * (sans joker ni tolérance), `checked` les options à cocher quand plusieurs sont permises. `null` si le trou n'a pas d'option.
 */
export function bestClozeAnswer(p: ClozePart): { index: number; text: string; checked: number[] } | null {
  const top = Math.max(...p.options.map((o) => o.fraction))
  const index = p.options.findIndex((o) => o.fraction === top)
  if (index < 0) return null
  const o = p.options[index]
  return {
    index,
    text: p.kind === 'nm' ? o.text.split(':')[0].trim() : plain(o.text).replace(/\*/g, '').trim(),
    checked: p.options.map((x, k) => (x.fraction > 0 ? k : -1)).filter((k) => k >= 0),
  }
}

// ---- Glisser-déposer sur texte ----

/** Deux choix (numéros à partir de 1, comme [[n]]) de même texte et de même groupe sont équivalents, comme dans Moodle. */
export function sameDragChoice(boxes: DragBox[], a: string, b: string | undefined): boolean {
  if (a === b) return true
  const x = boxes[+a - 1]
  const y = boxes[+(b ?? '') - 1]
  return !!x && !!y && x.group === y.group && x.text.trim() === y.text.trim()
}

/** Part des zones bien remplies ; chaque zone donne le choix déposé ('' si vide) et le choix attendu. */
export function gradeDragText(q: Question, zones: { given: string; expected: string | undefined }[]): { fraction: number; answered: boolean; good: boolean[] } {
  const boxes = dragBoxes(q).map((b) => b.box)
  const good = zones.map((z) => z.given !== '' && sameDragChoice(boxes, z.given, z.expected))
  return { fraction: zones.length ? good.filter(Boolean).length / zones.length : 0, answered: zones.some((z) => z.given), good }
}

// ---- Meilleure réponse (bouton « Remplir les bonnes réponses ») ----

/** Réponse la mieux notée de la question (la première en cas d'égalité). */
export const bestAnswer = (q: Question): Answer | undefined => [...q.answers].sort((a, b) => frac(b) - frac(a))[0]

/** Clés des réponses à cocher : la meilleure seule pour un choix unique ou un vrai/faux, sinon toutes celles qui rapportent. */
export function bestChoice(q: Question): string[] {
  const single = q.type === 'truefalse' || getProp(q, 'single') !== 'false'
  const best = bestAnswer(q)
  const good = single ? (best && frac(best) > 0 ? [best] : []) : q.answers.filter((a) => frac(a) > 0)
  return good.map((a) => a.k)
}

export const bestPairs = (rows: SubQuestion[]): Record<string, string> => Object.fromEntries(rows.map((s) => [s.k, s.answer.trim()]))

/** Texte à taper pour une réponse courte : la meilleure réponse sans ses jokers ; `null` si la question n'a pas de réponse. */
export function bestShortAnswer(q: Question): string | null {
  const best = bestAnswer(q)
  return best ? plain(best.rt.text).replace(/\*/g, '').trim() : null
}

/** Saisie (et unité à choisir dans la liste, le cas échéant) qui donne la meilleure note à une question numérique. */
export function bestNumerical(q: Question): { typed: string; unit?: string } | null {
  const best = bestAnswer(q)
  if (!best) return null
  // Avec des unités notées, on donne celle de multiplicateur 1 (la valeur de la clé telle quelle).
  const base = unitMode(q) === 'graded' ? getUnits(q).find((u) => (parseFloat(u.multiplier) || 1) === 1)?.name ?? '' : ''
  const value = best.rt.text.trim()
  if (unitChoice(q)) return { typed: value, unit: base }
  return { typed: base ? (getProp(q, 'unitsleft') === '1' ? `${base} ${value}` : `${value} ${base}`) : value }
}
