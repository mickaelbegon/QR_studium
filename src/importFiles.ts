// Import d'un fichier JSON déposé dans l'application : il est reconnu à son contenu (titres, niveaux,
// étiquettes, scores, distracteurs proposés, sinon rapport de révision), appliqué à la banque, et résumé en une phrase.
import { parseLevels } from './levels'
import { qName } from './model'
import { parseTitles } from './plan'
import { parseProposals } from './Proposals'
import { parseScores } from './scores'
import type { Bank } from './store'
import { parseTagFile } from './tagFile'

/** Applique le fichier à la banque (en demandant confirmation quand le contenu des questions change) ; rend le message à afficher. */
export async function importJson(bank: Bank, f: File): Promise<string> {
  // Un fichier de titres : [{ id_origine, nouveau }]. Seul le titre des questions reconnues change.
  const titles = parseTitles(await f.text())
  if (titles) {
    const plan = bank.planTitles(titles)
    const n = plan.updates.length
    const rest = `${plan.same} déjà à jour` + (plan.unknown ? `, ${plan.unknown} sans correspondance` : '')
    if (!n) return `« ${f.name} » : aucun titre à changer (${rest})`
    if (confirm(`« ${f.name} » renomme ${n} question${n > 1 ? 's' : ''} (${rest}).\n\n${plan.updates.slice(0, 6).map((q) => '• ' + qName(q)).join('\n')}${n > 6 ? '\n…' : ''}\n\nSeul le titre change ; l’ancien reste dans l’historique. Continuer ?`)) {
      await bank.applyUpdate(plan, `Titre renommé depuis ${f.name}`)
      return `« ${f.name} » : ${n} question${n > 1 ? 's' : ''} renommée${n > 1 ? 's' : ''}`
    }
    return `« ${f.name} » : renommage annulé`
  }
  // Un fichier de niveaux : [{ cle, niveau }]. Il pose l'étiquette « niveau-… » sur chaque question.
  const levels = parseLevels(await f.text())
  if (levels) {
    const plan = bank.planLevels(levels)
    const n = plan.updates.length
    const rest = `${plan.same} déjà à jour` + (plan.unknown ? `, ${plan.unknown} sans correspondance` : '')
    if (!n) return `« ${f.name} » : aucun niveau à changer (${rest})`
    if (confirm(`« ${f.name} » pose une étiquette de niveau sur ${n} question${n > 1 ? 's' : ''} (${rest}).\n\nCes étiquettes (niveau-sait, niveau-comprend…) seront exportées vers StudiUM. La version actuelle de chaque question reste dans son historique. Continuer ?`)) {
      await bank.applyUpdate(plan, `Niveau attribué depuis ${f.name}`)
      return `« ${f.name} » : niveau attribué à ${n} question${n > 1 ? 's' : ''}`
    }
    return `« ${f.name} » : attribution annulée`
  }
  // Un fichier d'étiquettes : [{ cle, etiquette }]. Une seule étiquette par famille (« papier-… ») et par question.
  const tagEntries = parseTagFile(await f.text())
  if (tagEntries) {
    const plan = bank.planTags(tagEntries)
    const n = plan.updates.length
    const rest = `${plan.same} déjà à jour` + (plan.unknown ? `, ${plan.unknown} sans correspondance` : '')
    const kinds = [...new Set(tagEntries.map((e) => e.tag))].sort().join(', ')
    if (!n) return `« ${f.name} » : aucune étiquette à changer (${rest})`
    if (confirm(`« ${f.name} » pose une étiquette (${kinds}) sur ${n} question${n > 1 ? 's' : ''} (${rest}).

Ces étiquettes seront exportées vers StudiUM. La version actuelle de chaque question reste dans son historique. Continuer ?`)) {
      await bank.applyUpdate(plan, `Étiquette posée depuis ${f.name}`)
      return `« ${f.name} » : étiquette posée sur ${n} question${n > 1 ? 's' : ''}`
    }
    return `« ${f.name} » : attribution annulée`
  }
  // Un fichier de scores : [{ cle, difficulte, temps_min }].
  const scores = parseScores(await f.text())
  if (scores) {
    const r = await bank.importScores(scores)
    return `« ${f.name} » : difficulté et temps appliqués à ${r.matched} question${r.matched > 1 ? 's' : ''} sur ${r.total}`
  }
  // Un fichier de propositions de distracteurs se reconnaît à son contenu.
  const proposals = parseProposals(await f.text())
  if (proposals) {
    const p = await bank.importProposals(proposals)
    return `« ${f.name} » : ${p.matched} proposition${p.matched > 1 ? 's' : ''} de distracteurs rattachée${p.matched > 1 ? 's' : ''} sur ${p.total}`
  }
  const r = await bank.importReport(f)
  return `rapport « ${f.name} » : ${r.matched} note${r.matched > 1 ? 's' : ''} rattachée${r.matched > 1 ? 's' : ''} sur ${r.total}`
}
