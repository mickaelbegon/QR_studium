// Ce que montre l'écran « Banque » (src/bankView.ts) : arbre des catégories, compteurs et filtres, sans React.
import { describe, expect, it } from 'vitest'
import { type Filters, categoryTree, commonCategoryDepth, emptyCategories, examCountsByCategory, filterQuestions } from '../src/bankView'
import { fileSafe, stamp } from '../src/download'
import { type Issue, lintQuestion } from '../src/lint'
import { type Question, SEP, emptyReview, qName, searchText } from '../src/model'
import { parseMoodleXml } from '../src/moodleXml'
import { categoryBlock, questionXml, quiz, tagsXml } from './helpers/xml'

const mc = (name: string, tags: string[] = [], text = 'Énoncé') =>
  questionXml('multichoice', name, '<single>true</single><answer fraction="100" format="html"><text>Bonne</text></answer><answer fraction="0" format="html"><text>Mauvaise</text></answer>' + (tags.length ? tagsXml(...tags) : ''), `<p>${text}</p>`)
const tf = (name: string) => questionXml('truefalse', name, '<answer fraction="100" format="html"><text>true</text></answer><answer fraction="0" format="html"><text>false</text></answer>')

/** Lit une banque et numérote les questions dans l'ordre du fichier. */
function read(xml: string) {
  const bank = parseMoodleXml(xml, 'test.xml')
  bank.questions.forEach((q, i) => (q.meta.order = i + 1))
  return bank
}
const key = (...parts: string[]) => parts.join(SEP)

describe('categoryTree', () => {
  it('un nœud par niveau, avec le nombre de questions du niveau et de ses sous-niveaux', () => {
    const { questions, categories } = read(quiz(categoryBlock('$course$/top/Cours/A'), mc('1'), mc('2'), categoryBlock('$course$/top/Cours/B/B1'), mc('3'), categoryBlock('$course$/top/Cours/Vide')))
    expect(categoryTree(questions, categories)).toEqual([
      { key: 'Cours', label: 'Cours', depth: 0, count: 3 },
      { key: key('Cours', 'A'), label: 'A', depth: 1, count: 2 },
      { key: key('Cours', 'B'), label: 'B', depth: 1, count: 1 },
      { key: key('Cours', 'B', 'B1'), label: 'B1', depth: 2, count: 1 },
      { key: key('Cours', 'Vide'), label: 'Vide', depth: 1, count: 0 },
    ])
  })

  it('suit l’ordre de la banque (rang médian), pas l’alphabet ; les catégories vides vont à la fin, par ordre alphabétique', () => {
    const { questions, categories } = read(quiz(categoryBlock('$course$/top/Zèbre'), mc('1'), categoryBlock('$course$/top/Vide b'), categoryBlock('$course$/top/Vide a'), categoryBlock('$course$/top/Abeille'), mc('2')))
    expect(categoryTree(questions, categories).map((n) => n.label)).toEqual(['Zèbre', 'Abeille', 'Vide a', 'Vide b'])
    // Quelques questions déplacées ne changent pas le rang d'une catégorie : c'est la médiane qui compte.
    questions[1].meta.order = 0
    expect(categoryTree(questions, categories).map((n) => n.label)).toEqual(['Abeille', 'Zèbre', 'Vide a', 'Vide b'])
  })

  it('question sans catégorie, et catégorie connue seulement par une question', () => {
    const { questions } = read(quiz(mc('Seule'), categoryBlock('$course$/top/A'), mc('Rangée')))
    expect(categoryTree(questions, []).map((n) => [n.label, n.count])).toEqual([['(Sans catégorie)', 1], ['A', 1]])
  })
})

describe('compteurs', () => {
  const bank = () => read(quiz(categoryBlock('$course$/top/Cours/A'), mc('1'), mc('2'), categoryBlock('$course$/top/Cours/B'), mc('3'), categoryBlock('$course$/top/Cours/Vide/Dessous'), categoryBlock('$course$/top/Cours')))

  it('examCountsByCategory : questions de l’examen par nœud ; rien sans examen', () => {
    const { questions } = bank()
    const exam = { id: 'e', name: 'Intra', created: 0, items: [questions[0].id, questions[2].id, 'disparue'] }
    expect([...examCountsByCategory(questions, exam)]).toEqual([['Cours', 2], [key('Cours', 'A'), 1], [key('Cours', 'B'), 1]])
    expect(examCountsByCategory(questions, null).size).toBe(0)
  })

  it('emptyCategories : catégories déclarées sans aucune question, sous-catégories comprises', () => {
    const { questions, categories } = bank()
    expect(emptyCategories(questions, categories)).toEqual(['$course$/top/Cours/Vide/Dessous'])
    expect(emptyCategories([], categories)).toHaveLength(4)
  })

  it('commonCategoryDepth : niveaux de tête partagés par toutes les catégories', () => {
    const { questions, categories } = bank()
    expect(commonCategoryDepth(questions, categories)).toBe(0)
    expect(commonCategoryDepth(questions, categories.filter((c) => c.path !== '$course$/top/Cours'))).toBe(1)
    expect(commonCategoryDepth(questions.slice(0, 1), [])).toBe(0)
    expect(commonCategoryDepth([], [])).toBe(0)
  })
})

describe('filterQuestions', () => {
  const NONE: Filters = { query: '', type: '', status: '', issues: false, proposal: false, difficulty: '', level: '', pertinence: '', direction: '', category: null }
  function setup() {
    const { questions } = read(
      quiz(
        categoryBlock('$course$/top/Cours/A'),
        mc('Levier', ['niveau-applique', 'pertinence-haute'], 'Bras de levier du biceps'),
        tf('Vecteur'),
        categoryBlock('$course$/top/Cours/AB'),
        mc('Vitesse', ['id-origine-2'], 'Vitesse moyenne du coureur'),
        mc('Sans bonne réponse').replace('fraction="100"', 'fraction="0"'),
      ),
    )
    const [levier, vecteur, vitesse] = questions
    levier.meta.status = 'validee'
    levier.meta.difficulty = 3
    vecteur.meta.proposal = { probleme: '', type: '', priorite: '', bonne: '', actuels: [], proposes: [], verifier: false, note: '', image: false }
    vitesse.meta.review = { ...emptyReview(), pertinence: 'Moyenne', direction: 'Améliorer' }
    const index = new Map(questions.map((q) => [q.id, searchText(q)]))
    const issues = new Map<string, Issue[]>(questions.map((q) => [q.id, lintQuestion(q)]))
    return (f: Partial<Filters>) => filterQuestions(questions, { ...NONE, ...f }, index, issues).map(qName)
  }

  it('sans filtre, toutes les questions dans l’ordre', () => {
    expect(setup()({})).toEqual(['Levier', 'Vecteur', 'Vitesse', 'Sans bonne réponse'])
  })

  it('chaque filtre, avec sa valeur « aucun »', () => {
    const f = setup()
    expect(f({ type: 'truefalse' })).toEqual(['Vecteur'])
    expect(f({ status: 'validee' })).toEqual(['Levier'])
    expect(f({ status: 'aucun' })).toEqual(['Vecteur', 'Vitesse', 'Sans bonne réponse'])
    expect(f({ proposal: true })).toEqual(['Vecteur'])
    expect(f({ difficulty: '3' })).toEqual(['Levier'])
    expect(f({ difficulty: 'aucune' })).toEqual(['Vecteur', 'Vitesse', 'Sans bonne réponse'])
    expect(f({ level: 'applique' })).toEqual(['Levier'])
    expect(f({ level: 'aucun' })).toEqual(['Vecteur', 'Vitesse', 'Sans bonne réponse'])
    expect(f({ direction: 'Améliorer' })).toEqual(['Vitesse'])
    expect(f({ issues: true })).toContain('Sans bonne réponse')
    expect(f({ issues: true })).not.toContain('Levier')
  })

  it('pertinence : celle de la note de révision, sinon celle de l’étiquette', () => {
    const f = setup()
    expect(f({ pertinence: 'Haute' })).toEqual(['Levier'])
    expect(f({ pertinence: 'Moyenne' })).toEqual(['Vitesse'])
  })

  it('catégorie : le nœud et ses sous-catégories, pas une catégorie dont le nom commence pareil', () => {
    const f = setup()
    expect(f({ category: key('Cours', 'A') })).toEqual(['Levier', 'Vecteur'])
    expect(f({ category: key('Cours', 'AB') })).toEqual(['Vitesse', 'Sans bonne réponse'])
    expect(f({ category: 'Cours' })).toHaveLength(4)
    expect(f({ category: 'Autre' })).toEqual([])
  })

  it('recherche : tous les mots, sans accents ni casse, dans énoncé, réponses et étiquettes ; les filtres se cumulent', () => {
    const f = setup()
    expect(f({ query: 'LEVIER biceps' })).toEqual(['Levier'])
    expect(f({ query: 'levier coureur' })).toEqual([])
    expect(f({ query: 'id-origine-2' })).toEqual(['Vitesse'])
    expect(f({ query: '  ' })).toHaveLength(4)
    expect(f({ query: 'vitesse', category: key('Cours', 'A') })).toEqual([])
    expect(f({ type: 'multichoice', status: 'aucun', category: key('Cours', 'AB') })).toEqual(['Vitesse', 'Sans bonne réponse'])
  })
})

describe('noms des fichiers exportés', () => {
  it('stamp : date et heure locales, à la minute', () => {
    expect(stamp(new Date(2026, 0, 5, 9, 7))).toBe('20260105-0907')
  })

  it('fileSafe : lettres (accents compris), chiffres, « _ » et « - » ; le reste devient « _ », 60 caractères au plus', () => {
    expect(fileSafe('Intra H26 : cinématique / dynamique')).toBe('Intra_H26_cinématique_dynamique')
    expect(fileSafe('')).toBe('questions')
    expect(fileSafe('x'.repeat(80))).toHaveLength(60)
  })
})
