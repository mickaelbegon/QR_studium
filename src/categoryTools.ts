// Outils de la colonne « Catégories » : renommer la catégorie sélectionnée, rechercher-remplacer dans les noms
// de toutes les catégories, supprimer celles qui sont vides. Les dialogues sont ceux du navigateur (prompt, confirm).
import { useMemo } from 'react'
import type { Say } from './appHooks'
import { type CategoryNode, emptyCategories } from './bankView'
import { SEP, categoryKey, categoryLabel, categoryParts, mapCategory } from './model'
import type { Bank } from './store'

export function useCategoryTools(bank: Bank, o: { tree: CategoryNode[]; /** Catégorie sélectionnée (clé de nœud). */ cat: string | null; setCat: (key: string | null) => void; /** Faux si une modification en cours n'est pas abandonnée. */ leaveEdit: () => boolean; say: Say }) {
  const { questions, categories } = bank
  const { tree, cat, setCat, leaveEdit, say } = o
  const activeNode = tree.find((n) => n.key === cat) ?? null
  const emptyPaths = useMemo(() => emptyCategories(questions, categories), [questions, categories])
  const renameCategory = async () => {
    if (!activeNode || !leaveEdit()) return
    const depth = activeNode.depth
    const prefix = activeNode.key.split(SEP)
    const name = prompt('Nouveau nom de la catégorie :', activeNode.label)?.trim()
    if (!name || name === activeNode.label) return
    const under = (parts: string[]) => prefix.every((p, i) => parts[i] === p)
    const r = await bank.renameCategories((path) => (path && under(categoryParts(path)) ? mapCategory(path, (parts) => parts.map((p, i) => (i === depth ? name : p))) : path))
    setCat([...prefix.slice(0, depth), name].join(SEP))
    say(`Catégorie renommée en « ${name} » (${r.questions} question${r.questions > 1 ? 's' : ''} concernée${r.questions > 1 ? 's' : ''}).`)
  }
  const replaceInCategories = async () => {
    if (!leaveEdit()) return
    const find = prompt('Texte à remplacer dans les noms de catégories.\nUne expression régulière est acceptée ; celle proposée retire « Cours 03 – », « Cours 07-08 – », etc.', '^Cours \\d+(-\\d+)? [–-] ')
    if (!find) return
    const by = prompt('Remplacer par (laisser vide pour retirer) :', '')
    if (by === null) return
    let re: RegExp
    try {
      re = new RegExp(find, 'u')
    } catch {
      return alert('Expression invalide : ' + find)
    }
    const fn = (path: string) => (path ? mapCategory(path, (parts) => parts.map((p) => p.replace(re, by).trim() || p)) : path)
    const before = [...new Set([...categories.map((c) => c.path), ...questions.map((q) => q.category)])]
    const moved = before.filter((p) => fn(p) !== p)
    if (!moved.length) return say('Aucun nom de catégorie ne contient ce texte.')
    const sample = moved.slice(0, 6).map((p) => `• ${categoryLabel(p)}\n   → ${categoryLabel(fn(p))}`).join('\n')
    if (!confirm(`${moved.length} catégorie${moved.length > 1 ? 's' : ''} à renommer :\n\n${sample}${moved.length > 6 ? `\n… et ${moved.length - 6} autre${moved.length - 6 > 1 ? 's' : ''}` : ''}\n\nContinuer ?`)) return
    const r = await bank.renameCategories(fn)
    setCat(null)
    say(`${moved.length} catégorie${moved.length > 1 ? 's' : ''} renommée${moved.length > 1 ? 's' : ''} (${r.questions} question${r.questions > 1 ? 's' : ''} concernée${r.questions > 1 ? 's' : ''}).`)
  }
  const removeEmptyCategories = async () => {
    const n = emptyPaths.length
    if (!n || !confirm(`Supprimer ${n} catégorie${n > 1 ? 's' : ''} vide${n > 1 ? 's' : ''} ?\n\n${emptyPaths.slice(0, 10).map((p) => '• ' + categoryLabel(p)).join('\n')}${n > 10 ? '\n…' : ''}`)) return
    await bank.removeCategories(emptyPaths)
    if (cat !== null && !questions.some((q) => categoryKey(q.category) === cat || categoryKey(q.category).startsWith(cat + SEP))) setCat(null)
    say(`${n} catégorie${n > 1 ? 's' : ''} vide${n > 1 ? 's' : ''} supprimée${n > 1 ? 's' : ''}.`)
  }
  return { activeNode, emptyPaths, renameCategory, replaceInCategories, removeEmptyCategories }
}
