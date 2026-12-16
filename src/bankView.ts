// Ce que l'écran « Banque » montre, calculé à partir des questions : arbre des catégories, compteurs,
// liste filtrée. Fonctions pures, sans React : App.tsx les appelle et les mémorise.
import type { Issue } from './lint'
import { worst } from './lint'
import { levelOf } from './levels'
import { type Category, type Exam, type Question, SEP, categoryKey, categoryParts, fold } from './model'
import { pertinenceOf } from './report'

export interface CategoryNode {
  /** Niveaux affichés, du premier jusqu'à celui-ci, joints par SEP (voir categoryKey). */
  key: string
  label: string
  depth: number
  /** Questions de cette catégorie et de ses sous-catégories. */
  count: number
}

/** Clés de tous les niveaux d'un chemin : « A », « A›B », « A›B›C ». */
const keysOf = (path: string): string[] => {
  const parts = categoryParts(path)
  return parts.map((_, i) => parts.slice(0, i + 1).join(SEP))
}

/** Arbre des catégories, à plat et dans l'ordre d'affichage. */
export function categoryTree(questions: Question[], categories: Category[]): CategoryNode[] {
  const nodes = new Map<string, CategoryNode>()
  for (const path of [...categories.map((c) => c.path), ...questions.map((q) => q.category)]) {
    const parts = categoryParts(path)
    parts.forEach((label, i) => {
      const key = parts.slice(0, i + 1).join(SEP)
      if (!nodes.has(key)) nodes.set(key, { key, label, depth: i, count: 0 })
    })
  }
  for (const q of questions) for (const key of keysOf(q.category)) nodes.get(key)!.count++
  // Ordre de l'arbre : celui de la banque (rang médian des questions de chaque catégorie), pas l'ordre alphabétique,
  // pour que les cours restent dans l'ordre même sans numéro dans leur nom. La médiane ne bouge pas quand on
  // déplace quelques questions d'une catégorie à l'autre. Les catégories vides vont à la fin.
  const orders = new Map<string, number[]>()
  for (const q of questions)
    for (const key of keysOf(q.category)) {
      const list = orders.get(key)
      list ? list.push(q.meta.order) : orders.set(key, [q.meta.order])
    }
  const first = new Map([...orders].map(([k, v]) => [k, v.sort((x, y) => x - y)[v.length >> 1]]))
  const rank = (key: string) => {
    const parts = key.split(SEP)
    return parts.map((label, i) => ({ at: first.get(parts.slice(0, i + 1).join(SEP)) ?? Infinity, label }))
  }
  const ranks = new Map([...nodes.keys()].map((k) => [k, rank(k)]))
  return [...nodes.values()].sort((a, b) => {
    const ra = ranks.get(a.key)!
    const rb = ranks.get(b.key)!
    for (let i = 0; i < Math.min(ra.length, rb.length); i++) {
      if (ra[i].label === rb[i].label) continue
      return ra[i].at !== rb[i].at ? (ra[i].at < rb[i].at ? -1 : 1) : ra[i].label.localeCompare(rb[i].label, 'fr')
    }
    return ra.length - rb.length
  })
}

/** Nombre de questions de chaque catégorie (clé de nœud) déjà retenues dans l'examen. */
export function examCountsByCategory(questions: Question[], exam: Exam | null): Map<string, number> {
  const counts = new Map<string, number>()
  if (!exam) return counts
  const chosen = new Set(exam.items)
  for (const q of questions) {
    if (!chosen.has(q.id)) continue
    for (const key of keysOf(q.category)) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

/** Nombre de premiers niveaux communs à toutes les catégories (« KIN2024 – Banque… ») : les menus ne les répètent pas. */
export function commonCategoryDepth(questions: Question[], categories: Category[]): number {
  const all = [...new Set([...categories.map((c) => c.path), ...questions.map((q) => q.category)])].filter(Boolean).map(categoryParts)
  if (all.length < 2) return 0
  let n = 0
  while (all.every((p) => p.length > n + 1 && p[n] === all[0][n])) n++
  return n
}

/** Chemins des catégories déclarées qui ne contiennent aucune question, ni directement ni dans une sous-catégorie. */
export function emptyCategories(questions: Question[], categories: Category[]): string[] {
  const used = new Set<string>()
  for (const q of questions) for (const key of keysOf(q.category)) used.add(key)
  return categories.map((c) => c.path).filter((p) => !used.has(categoryKey(p)))
}

/** Filtres de la liste ; une valeur vide (ou `null` pour la catégorie) ne filtre pas. */
export interface Filters {
  query: string
  type: string
  /** Statut, ou « aucun ». */
  status: string
  /** Seulement les questions qui ont une alerte. */
  issues: boolean
  /** Seulement les questions qui ont des distracteurs proposés. */
  proposal: boolean
  /** Difficulté (« 1 » à « 5 »), ou « aucune ». */
  difficulty: string
  /** Niveau cognitif, ou « aucun ». */
  level: string
  pertinence: string
  direction: string
  /** Clé de nœud de l'arbre : la catégorie et ses sous-catégories. */
  category: string | null
}

/**
 * Questions qui passent tous les filtres. `index` donne le texte de recherche de chaque question (searchText),
 * `issues` ses alertes ; chaque mot de la recherche doit s'y trouver.
 */
export function filterQuestions(questions: Question[], f: Filters, index: Map<string, string>, issues: Map<string, Issue[]>): Question[] {
  const words = fold(f.query).split(/\s+/).filter(Boolean)
  return questions.filter((q) => {
    if (f.type && q.type !== f.type) return false
    if (f.status && (q.meta.status || 'aucun') !== f.status) return false
    if (f.issues && !worst(issues.get(q.id) ?? [])) return false
    if (f.proposal && !q.meta.proposal) return false
    if (f.difficulty && String(q.meta.difficulty ?? 'aucune') !== f.difficulty) return false
    if (f.level && (levelOf(q) || 'aucun') !== f.level) return false
    if (f.pertinence && pertinenceOf(q) !== f.pertinence) return false
    if (f.direction && (q.meta.review?.direction ?? '') !== f.direction) return false
    if (f.category !== null) {
      const key = categoryKey(q.category)
      if (key !== f.category && !key.startsWith(f.category + SEP)) return false
    }
    const text = index.get(q.id) ?? ''
    return words.every((w) => text.includes(w))
  })
}
