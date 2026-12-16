// Les fichiers du dossier exemples/ servent de modèle aux collègues et aux IA : ils doivent
// rester lisibles par l'application, et leurs clés doivent désigner des questions de la banque d'exemple.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseLevels } from '../src/levels'
import { lintQuestion, worst } from '../src/lint'
import { qName } from '../src/model'
import { parseMoodleXml } from '../src/moodleXml'
import { parseProposals } from '../src/Proposals'
import { originId, parseReport } from '../src/report'
import { parseScores } from '../src/scores'
import { parseTagFile } from '../src/tagFile'

const read = (name: string) => readFileSync(new URL('../exemples/' + name, import.meta.url), 'utf8')
const bank = parseMoodleXml(read('banque-exemple.xml'), 'banque-exemple.xml').questions
const ids = new Set(bank.map(originId).filter((o): o is number => o !== null))
const titles = new Set(bank.map(qName))
const known = (e: { origine: number | null; titre: string }) => (e.origine !== null ? ids.has(e.origine) : titles.has(e.titre))

describe('dossier exemples/', () => {
  it('la banque d’exemple se lit : 7 questions, aucune alerte bloquante, une pertinence chacune', () => {
    expect(bank).toHaveLength(7)
    expect(ids.size).toBe(6)
    expect(bank.filter((q) => worst(lintQuestion(q)) === 'error').map(qName)).toEqual([])
    expect(bank.filter((q) => q.category.endsWith('/0 – À corriger avant usage')).map((q) => q.tags.includes('statut-corriger-avant-usage'))).toEqual([true])
    for (const q of bank) expect(q.tags.filter((t) => t.startsWith('pertinence-'))).toHaveLength(1)
  })

  it('étiquettes, niveaux et scores désignent chacun les 7 questions', () => {
    for (const entries of [parseTagFile(read('etiquettes-papier.json')), parseLevels(read('niveaux.json')), parseScores(read('scores.json'))]) {
      expect(entries).toHaveLength(7)
      expect(entries!.every(known)).toBe(true)
    }
  })

  it('le rapport de révision, les distracteurs et les titres se rattachent à la banque', () => {
    const report = parseReport(read('rapport-revision.json'), 'rapport-revision.json')
    expect(report.data.questions.every((r) => ids.has(r.id_moodle_origine))).toBe(true)
    expect(report.data.questions).toHaveLength(6)
    const proposals = parseProposals(read('distracteurs.json'))!
    expect([...proposals.keys()].every((id) => ids.has(id))).toBe(true)
    expect([...proposals.values()][0].proposes).toHaveLength(3)
    const renames: { id_origine: number; nouveau: string }[] = JSON.parse(read('titres.json'))
    expect(renames.every((r) => ids.has(r.id_origine) && r.nouveau.length <= 110)).toBe(true)
  })
})
