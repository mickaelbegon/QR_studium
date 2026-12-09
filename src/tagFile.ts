// Fichier d'étiquettes : pose sur chaque question une étiquette d'une « famille » (papier-facile,
// papier-adapter…). La famille est le préfixe jusqu'au premier tiret : une question n'en porte qu'une.
import type { Question } from './model'

export interface TagEntry {
  origine: number | null
  titre: string
  tag: string
}

/** Familles gérées par l'application elle-même : un fichier d'étiquettes n'y touche pas. */
const RESERVED = new Set(['id-', 'source-', 'variante-', 'niveau-'])

/** Préfixe d'une étiquette, tiret compris (« papier- ») ; chaîne vide si elle n'en a pas. */
export function tagFamily(tag: string): string {
  const t = tag.trim().toLowerCase()
  const i = t.indexOf('-')
  return i > 0 && i < t.length - 1 ? t.slice(0, i + 1) : ''
}

/** Lit un fichier [{ cle | id_origine | titre, etiquette }] ; `null` si le JSON est autre chose. */
export function parseTagFile(text: string): TagEntry[] | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (!Array.isArray(data) || !data.length || !data.every((x) => x && typeof x === 'object' && typeof (x as { etiquette?: unknown }).etiquette === 'string')) return null
  const out: TagEntry[] = []
  for (const x of data as Record<string, unknown>[]) {
    const cle = String(x.cle ?? x.id_origine ?? '')
    const titre = cle.startsWith('T:') ? cle.slice(2) : String(x.titre ?? '')
    const origine = /^\d+$/.test(cle) ? parseInt(cle, 10) : null
    const tag = String(x.etiquette).trim().toLowerCase().replace(/\s+/g, '-')
    const family = tagFamily(tag)
    if ((origine === null && !titre) || !family || RESERVED.has(family)) continue
    out.push({ origine, titre, tag })
  }
  return out
}

/** La question avec l'étiquette posée, à la place de toute autre étiquette de la même famille. */
export function withFamilyTag(q: Question, tag: string): Question {
  const family = tagFamily(tag)
  if (!family) return q
  const tags = q.tags.filter((t) => tagFamily(t) !== family)
  tags.push(tag)
  return { ...q, tags, hasTags: true }
}
