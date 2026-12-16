// Rapprochement d'un fichier (XML corrigé, titres, niveaux, étiquettes, scores, examens sauvegardés)
// avec les questions de la banque, et calcul de ce qui changerait.
// Fonctions pures : rien n'est écrit ici, c'est store.ts qui enregistre.
import { type LevelEntry, levelOf, withLevel } from './levels'
import { type Question, getText, qName, setText } from './model'
import { serializeQuestion } from './moodleXml'
import { originId } from './report'
import type { Score } from './scores'
import { type TagEntry, withFamilyTag } from './tagFile'

export interface UpdatePlan {
  /** Questions de la banque dont le contenu sera remplacé. */
  updates: Question[]
  same: number
  unknown: number
  files: Map<string, string>
}

/** Clé stable d'une question d'un fichier à l'autre : son identifiant d'origine, sinon son type et son nom. */
export const matchKey = (q: Question): string => {
  const o = originId(q)
  return o !== null ? 'o' + o : 'n' + q.type + '\n' + qName(q)
}

/** Contenu d'une question, hors catégorie et étiquettes (qui restent celles de la banque). */
const body = (q: Question): string => serializeQuestion({ ...q, tags: [], hasTags: false }, (h) => h)

/**
 * Compare les questions d'un fichier XML corrigé à la banque : celles qui sont reconnues et dont le contenu
 * diffère seront remplacées, en gardant l'identité, la catégorie, les étiquettes et les métadonnées de la banque.
 */
export function planContent(bank: Question[], incoming: Question[], files: Map<string, string>): UpdatePlan {
  // Une clé portée par deux questions de la banque est ambiguë : on n'y touche pas.
  const mine = new Map<string, Question | null>()
  for (const q of bank) {
    const k = matchKey(q)
    mine.set(k, mine.has(k) ? null : q)
  }
  const updates: Question[] = []
  const seen = new Set<string>()
  let same = 0
  let unknown = 0
  for (const q of incoming) {
    const k = matchKey(q)
    const cur = mine.get(k)
    if (!cur || seen.has(k)) {
      unknown++
      continue
    }
    seen.add(k)
    if (body(cur) === body(q)) same++
    else updates.push({ ...q, id: cur.id, category: cur.category, tags: cur.tags, hasTags: cur.hasTags, meta: cur.meta })
  }
  return { updates, same, unknown, files }
}

/** Questions dont le titre change, d'après une table identifiant d'origine → nouveau titre. */
export function planTitles(bank: Question[], titles: Map<number, string>): UpdatePlan {
  const updates: Question[] = []
  let same = 0
  const found = new Set<number>()
  for (const q of bank) {
    const o = originId(q)
    const name = o === null ? undefined : titles.get(o)
    if (o === null || name === undefined) continue
    found.add(o)
    if (name === qName(q)) {
      same++
      continue
    }
    const next = structuredClone(q)
    setText(next, 'name', { ...(getText(next, 'name') ?? { files: [] }), text: name })
    updates.push(next)
  }
  return { updates, same, unknown: titles.size - found.size, files: new Map() }
}

/** Table de titres d'un fichier JSON [{ id_origine, nouveau }] ; `null` si le fichier est autre chose. */
export function parseTitles(text: string): Map<number, string> | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (!Array.isArray(data) || !data.length || !data.every((x) => x && typeof x === 'object' && 'id_origine' in x && typeof (x as { nouveau?: unknown }).nouveau === 'string')) return null
  const out = new Map<number, string>()
  for (const x of data as { id_origine: string | number; nouveau: string }[]) {
    const id = parseInt(String(x.id_origine), 10)
    if (Number.isFinite(id) && x.nouveau.trim()) out.set(id, x.nouveau.trim())
  }
  return out
}

/**
 * Entrée d'un fichier désignant une question : par identifiant d'origine quand elle en a un, sinon par titre.
 * Rend la fonction qui retrouve l'entrée d'une question de la banque (l'identifiant d'abord, le titre à défaut).
 * Si deux entrées désignent la même question, la dernière l'emporte.
 */
export function entryFinder<E extends { origine: number | null; titre: string }>(entries: E[]): (q: Question) => E | undefined {
  const byOrigin = new Map<number, E>()
  const byTitle = new Map<string, E>()
  for (const e of entries) e.origine !== null ? byOrigin.set(e.origine, e) : byTitle.set(e.titre.trim(), e)
  return (q) => {
    const o = originId(q)
    return (o !== null ? byOrigin.get(o) : undefined) ?? byTitle.get(qName(q).trim())
  }
}

/** Plan commun aux fichiers « une valeur par question » : `has` dit si la question porte déjà la valeur, `set` la lui donne. */
function planEntries<E extends { origine: number | null; titre: string }>(bank: Question[], entries: E[], value: (e: E) => string, has: (q: Question, v: string) => boolean, set: (q: Question, v: string) => Question): UpdatePlan {
  const find = entryFinder(entries)
  const updates: Question[] = []
  let same = 0
  let found = 0
  for (const q of bank) {
    const e = find(q)
    const v = e ? value(e) : ''
    if (!v) continue
    found++
    if (has(q, v)) same++
    else updates.push(set(q, v))
  }
  return { updates, same, unknown: entries.length - found, files: new Map() }
}

/** Questions dont l'étiquette de niveau change, d'après un fichier de niveaux. */
export const planLevels = (bank: Question[], entries: LevelEntry[]): UpdatePlan =>
  planEntries(bank, entries, (e) => e.level, (q, level) => levelOf(q) === level, withLevel)

/** Questions dont une étiquette change, d'après un fichier d'étiquettes. */
export const planTags = (bank: Question[], entries: TagEntry[]): UpdatePlan =>
  planEntries(bank, entries, (e) => e.tag, (q, tag) => q.tags.some((t) => t.trim().toLowerCase() === tag), withFamilyTag)

/** Questions dont la difficulté ou le temps change ; un score absent du fichier n'efface pas la valeur en place. */
export function scoreChanges(bank: Question[], scores: Score[]): Question[] {
  const find = entryFinder(scores)
  const changed: Question[] = []
  for (const q of bank) {
    const s = find(q)
    if (!s) continue
    const difficulty = s.difficulty ?? q.meta.difficulty
    const minutes = s.minutes ?? q.meta.minutes
    if (difficulty !== q.meta.difficulty || minutes !== q.meta.minutes) changed.push({ ...q, meta: { ...q.meta, difficulty, minutes } })
  }
  return changed
}

/**
 * Questions d'un examen sauvegardé, retrouvées dans la banque : par identifiant d'origine (celui de la note de
 * révision, sinon de l'étiquette), à défaut par titre exact. Celles qui ont disparu sont laissées de côté.
 */
export function examItems(bank: Question[], wanted: { nom: string; id_origine: number | null }[]): string[] {
  const byOrigin = new Map<number, string>()
  const byName = new Map<string, string>()
  for (const q of bank) {
    const o = q.meta.review?.origine ?? originId(q)
    if (o != null) byOrigin.set(o, q.id)
    byName.set(qName(q), q.id)
  }
  return wanted.map((x) => (x.id_origine != null ? byOrigin.get(x.id_origine) : undefined) ?? byName.get(x.nom)).filter((id): id is string => !!id)
}
