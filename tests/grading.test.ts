// Notation de la vue étudiant, sans DOM : chaque fonction de src/grading.ts reçoit des valeurs et rend une note.
import { describe, expect, it } from 'vitest'
import { parseCloze } from '../src/cloze'
import {
  bestAnswer,
  bestChoice,
  bestClozeAnswer,
  bestNumerical,
  bestPairs,
  bestShortAnswer,
  clozeExpected,
  clozeFraction,
  gradeChoice,
  gradeClozePart,
  gradeDragText,
  gradeMatching,
  gradeShortAnswer,
  sameDragChoice,
  textMatches,
} from '../src/grading'
import type { Question } from '../src/model'
import { parseMoodleXml } from '../src/moodleXml'
import { points } from '../src/scores'
import { gradeNumerical } from '../src/units'

const cd = (s: string) => `<![CDATA[${s}]]>`
const qt = (html: string) => `<questiontext format="html"><text>${cd(html)}</text></questiontext>`
const ans = (fraction: number, t: string, extra = '') => `<answer fraction="${fraction}" format="html"><text>${cd(t)}</text>${extra}</answer>`
const units = (...u: [string, string][]) => `<units>${u.map(([n, m]) => `<unit><multiplier>${m}</multiplier><unit_name>${n}</unit_name></unit>`).join('')}</units>`
const box = (text: string, group = '1') => `<dragbox><text>${text}</text><group>${group}</group></dragbox>`

function question(type: string, body: string): Question {
  return parseMoodleXml(`<?xml version="1.0"?><quiz><question type="${type}"><name><text>Q</text></name>${body}</question></quiz>`, 'test.xml').questions[0]
}
const part = (cloze: string) => parseCloze(cloze)[0]

describe('textMatches', () => {
  it('ignore la casse et les espaces autour, sauf demande contraire', () => {
    expect(textMatches('Paris', '  paris ')).toBe(true)
    expect(textMatches('Paris', 'paris', true)).toBe(false)
    expect(textMatches('Paris', 'Paris', true)).toBe(true)
  })

  it('« * » remplace n’importe quelle suite ; les autres caractères spéciaux sont littéraux', () => {
    expect(textMatches('Par*', 'Paris')).toBe(true)
    expect(textMatches('*ville*', 'la ville rose')).toBe(true)
    expect(textMatches('a.c', 'abc')).toBe(false)
    expect(textMatches('f(x)+1', 'f(x)+1')).toBe(true)
    expect(textMatches('Paris', 'Paris, France')).toBe(false)
  })
})

describe('choix multiple et vrai/faux', () => {
  const multi = () => question('multichoice', qt('?') + '<single>false</single>' + ans(50, 'a') + ans(50, 'b') + ans(-100, 'c') + ans(0, 'd'))
  const keys = (q: Question, ...texts: string[]) => new Set(q.answers.filter((a) => texts.includes(a.rt.text)).map((a) => a.k))

  it('gradeChoice additionne les fractions et borne entre 0 et 1', () => {
    const q = multi()
    expect(gradeChoice(q.answers, keys(q, 'a', 'b'))).toEqual({ fraction: 1, answered: true })
    expect(gradeChoice(q.answers, keys(q, 'a'))).toEqual({ fraction: 0.5, answered: true })
    expect(gradeChoice(q.answers, keys(q, 'a', 'c'))).toEqual({ fraction: 0, answered: true })
    expect(gradeChoice(q.answers, new Set())).toEqual({ fraction: 0, answered: false })
  })

  it('bestChoice : toutes les réponses qui rapportent (plusieurs réponses), la meilleure seule (choix unique)', () => {
    const q = multi()
    expect(bestChoice(q)).toEqual([...keys(q, 'a', 'b')])
    const single = question('multichoice', qt('?') + '<single>true</single>' + ans(50, 'a') + ans(100, 'b') + ans(0, 'c'))
    expect(bestChoice(single)).toEqual([...keys(single, 'b')])
    expect(bestAnswer(single)?.rt.text).toBe('b')
  })

  it('bestChoice : rien à cocher si aucune réponse ne rapporte ; vrai/faux traité comme un choix unique', () => {
    expect(bestChoice(question('multichoice', qt('?') + '<single>true</single>' + ans(0, 'a') + ans(0, 'b')))).toEqual([])
    const tf = question('truefalse', qt('?') + ans(0, 'false') + ans(100, 'true'))
    expect(bestChoice(tf)).toEqual([...keys(tf, 'true')])
  })
})

describe('appariement', () => {
  const q = () =>
    question(
      'matching',
      qt('?') +
        '<subquestion format="html"><text>Force</text><answer><text> N </text></answer></subquestion><subquestion format="html"><text>Énergie</text><answer><text>J</text></answer></subquestion>',
    )

  it('gradeMatching : part des lignes justes ; bestPairs donne la clé', () => {
    const rows = q().subquestions
    expect(gradeMatching(rows, bestPairs(rows))).toEqual({ fraction: 1, answered: true })
    expect(gradeMatching(rows, { [rows[0].k]: 'N', [rows[1].k]: 'N' })).toEqual({ fraction: 0.5, answered: true })
    expect(gradeMatching(rows, {})).toEqual({ fraction: 0, answered: false })
    expect(gradeMatching([], {})).toEqual({ fraction: 0, answered: false })
  })
})

describe('réponse courte', () => {
  it('gradeShortAnswer : première réponse acceptée, dans l’ordre de la question', () => {
    const q = question('shortanswer', qt('?') + '<usecase>0</usecase>' + ans(100, 'Par*') + ans(50, 'Lyon') + ans(0, '*'))
    expect(gradeShortAnswer(q, 'paris')).toBe(1)
    expect(gradeShortAnswer(q, 'LYON')).toBe(0.5)
    expect(gradeShortAnswer(q, 'Rome')).toBe(0)
  })

  it('usecase=1 : la casse compte', () => {
    const q = question('shortanswer', qt('?') + '<usecase>1</usecase>' + ans(100, 'Paris'))
    expect(gradeShortAnswer(q, 'Paris')).toBe(1)
    expect(gradeShortAnswer(q, 'paris')).toBe(0)
  })

  it('bestShortAnswer retire les jokers ; null sans réponse', () => {
    expect(bestShortAnswer(question('shortanswer', qt('?') + ans(50, 'Lyon') + ans(100, '*ville*')))).toBe('ville')
    expect(bestShortAnswer(question('shortanswer', qt('?')))).toBeNull()
  })
})

describe('numérique', () => {
  const tol = '<tolerance>0</tolerance>'
  const graded = (left: boolean, ...u: [string, string][]) =>
    question('numerical', qt('?') + `<unitgradingtype>1</unitgradingtype><unitpenalty>0.1</unitpenalty><showunits>0</showunits><unitsleft>${left ? 1 : 0}</unitsleft>` + units(...u) + ans(100, '500', tol))

  it('bestNumerical : nombre seul, unité à droite ou à gauche, ou unité à choisir dans la liste', () => {
    expect(bestNumerical(question('numerical', qt('?') + ans(100, '9.81', tol)))).toEqual({ typed: '9.81' })
    expect(bestNumerical(graded(false, ['N', '1'], ['kN', '0.001']))).toEqual({ typed: '500 N' })
    expect(bestNumerical(graded(true, ['m2', '1']))).toEqual({ typed: 'm2 500' })
    const list = question('numerical', qt('?') + '<unitgradingtype>1</unitgradingtype><showunits>2</showunits>' + units(['kN', '0.001'], ['N', '1']) + ans(100, '500', tol))
    expect(bestNumerical(list)).toEqual({ typed: '500', unit: 'N' })
    expect(bestNumerical(question('numerical', qt('?')))).toBeNull()
  })

  it('unité à gauche contenant un chiffre : le nombre est lu à la fin', () => {
    const q = graded(true, ['m2', '1'], ['cm2', '10000'])
    expect(gradeNumerical(q, 'm2 500')).toMatchObject({ fraction: 1, unitProblem: '' })
    expect(gradeNumerical(q, 'cm2 5000000')).toMatchObject({ fraction: 1, unitProblem: '' })
    expect(gradeNumerical(q, 'm2 2,5e2')).toMatchObject({ fraction: 0, unitProblem: '' })
    expect(gradeNumerical(q, '500').unitProblem).toBe('absente')
    expect(gradeNumerical(q, 'm3 500')).toMatchObject({ fraction: 0, unitProblem: 'inconnue' })
  })

  it('unité à gauche mais tapée à droite : la lecture d’avant (premier nombre) reste acceptée', () => {
    expect(gradeNumerical(graded(true, ['m2', '1']), '500 m2')).toMatchObject({ fraction: 1, unitProblem: '' })
    expect(gradeNumerical(graded(true, ['N', '1']), '500 N')).toMatchObject({ fraction: 1, unitProblem: '' })
  })

  it('unité à droite : rien ne change', () => {
    const q = graded(false, ['m2', '1'])
    expect(gradeNumerical(q, '500 m2')).toMatchObject({ fraction: 1, unitProblem: '' })
    expect(gradeNumerical(q, 'm2 500')).toMatchObject({ fraction: 0, unitProblem: 'inconnue' })
  })
})

describe('cloze', () => {
  it('trou à réponse courte : joker, casse, rétroaction, champ vide', () => {
    const p = part('{1:SA:=Paris#Bravo~%50%Lyon#Presque~*#Non}')
    expect(gradeClozePart(p, { field: 'text', value: ' paris ' })).toEqual({ fraction: 1, answered: true, feedback: 'Bravo' })
    expect(gradeClozePart(p, { field: 'text', value: 'Lyon' })).toEqual({ fraction: 0.5, answered: true, feedback: 'Presque' })
    expect(gradeClozePart(p, { field: 'text', value: 'Rome' })).toEqual({ fraction: 0, answered: true, feedback: 'Non' })
    expect(gradeClozePart(p, { field: 'text', value: '   ' })).toEqual({ fraction: 0, answered: false, feedback: '' })
    expect(gradeClozePart(p, null)).toEqual({ fraction: 0, answered: false, feedback: '' })
  })

  it('codes sensibles à la casse : SHORTANSWER_C, SAC, MWC (et eux seuls)', () => {
    for (const code of ['SHORTANSWER_C', 'SAC', 'MWC']) {
      const p = part(`{1:${code}:=Paris}`)
      expect(p.caseSensitive, code).toBe(true)
      expect(gradeClozePart(p, { field: 'text', value: 'paris' }).fraction, code).toBe(0)
      expect(gradeClozePart(p, { field: 'text', value: 'Paris' }).fraction, code).toBe(1)
    }
    for (const code of ['SHORTANSWER', 'SA', 'MW', 'MULTICHOICE', 'MCS', 'NUMERICAL']) expect(part(`{1:${code}:=1}`).caseSensitive, code).toBeUndefined()
  })

  it('trou numérique : tolérance après « : », virgule décimale acceptée', () => {
    const p = part('{2:NM:=3.5:0.1~%50%4:0}')
    expect(gradeClozePart(p, { field: 'text', value: '3,45' }).fraction).toBe(1)
    expect(gradeClozePart(p, { field: 'text', value: '3.7' }).fraction).toBe(0)
    expect(gradeClozePart(p, { field: 'text', value: '4' }).fraction).toBe(0.5)
    expect(gradeClozePart(p, { field: 'text', value: 'abc' })).toEqual({ fraction: 0, answered: true, feedback: '' })
  })

  it('menu : rang de l’option choisie ; cases : somme bornée et rétroactions réunies', () => {
    const menu = part('{1:MC:=bon#oui~faux#non}')
    expect(gradeClozePart(menu, { field: 'menu', value: '0' })).toEqual({ fraction: 1, answered: true, feedback: 'oui' })
    expect(gradeClozePart(menu, { field: 'menu', value: '1' })).toEqual({ fraction: 0, answered: true, feedback: 'non' })
    expect(gradeClozePart(menu, { field: 'menu', value: '' }).answered).toBe(false)
    expect(gradeClozePart(menu, { field: 'menu', value: '7' }).answered).toBe(false)
    const boxes = part('{1:MR:%50%a#A~%50%b#B~%-100%c}')
    expect(gradeClozePart(boxes, { field: 'boxes', values: [0, 1] })).toEqual({ fraction: 1, answered: true, feedback: 'A B' })
    expect(gradeClozePart(boxes, { field: 'boxes', values: [0, 2] })).toEqual({ fraction: 0, answered: true, feedback: 'A' })
    expect(gradeClozePart(boxes, { field: 'boxes', values: [] }).answered).toBe(false)
  })

  it('clozeFraction pondère par le poids des trous', () => {
    const parts = parseCloze('{1:SA:=a} {3:SA:=b}')
    const grade = (a: string, b: string) => clozeFraction(parts, [gradeClozePart(parts[0], { field: 'text', value: a }), gradeClozePart(parts[1], { field: 'text', value: b })])
    expect(grade('a', 'b')).toBe(1)
    expect(grade('a', 'x')).toBe(0.25)
    expect(grade('x', 'b')).toBe(0.75)
    expect(clozeFraction([], [])).toBe(0)
  })

  it('bestClozeAnswer : option la mieux notée, texte sans joker ni tolérance, cases qui rapportent', () => {
    expect(bestClozeAnswer(part('{1:SA:%50%x~=*Paris*}'))).toEqual({ index: 1, text: 'Paris', checked: [0, 1] })
    expect(bestClozeAnswer(part('{1:NM:=3.5:0.1}'))).toMatchObject({ index: 0, text: '3.5' })
    expect(bestClozeAnswer(part('{1:MR:%50%a~%-50%b~%50%c}'))).toMatchObject({ index: 0, checked: [0, 2] })
    expect(bestClozeAnswer({ raw: '', weight: 1, kind: 'sa', options: [] })).toBeNull()
  })

  it('clozeExpected : seulement les réponses à 100 %, en texte brut', () => {
    expect(clozeExpected(part('{1:SA:=<b>Paris</b>~=Lutèce~%50%Lyon}'))).toEqual(['Paris', 'Lutèce'])
  })
})

describe('glisser-déposer sur texte', () => {
  const boxes = [
    { text: 'x', group: '1', infinite: false },
    { text: ' x ', group: '1', infinite: false },
    { text: 'x', group: '2', infinite: false },
  ]

  it('sameDragChoice : même numéro, ou même texte et même groupe', () => {
    expect(sameDragChoice(boxes, '1', '1')).toBe(true)
    expect(sameDragChoice(boxes, '2', '1')).toBe(true)
    expect(sameDragChoice(boxes, '3', '1')).toBe(false)
    expect(sameDragChoice(boxes, '9', '1')).toBe(false)
    expect(sameDragChoice(boxes, '1', undefined)).toBe(false)
  })

  it('gradeDragText : part des zones justes, zone vide fausse', () => {
    const q = question('ddwtos', qt('[[1]] [[2]] [[3]]') + box('x') + box('x') + box('y'))
    const zones = (...given: string[]) => given.map((g, i) => ({ given: g, expected: String(i + 1) }))
    expect(gradeDragText(q, zones('1', '2', '3'))).toEqual({ fraction: 1, answered: true, good: [true, true, true] })
    expect(gradeDragText(q, zones('2', '1', '3')).fraction).toBe(1)
    expect(gradeDragText(q, zones('3', '', '3'))).toEqual({ fraction: 1 / 3, answered: true, good: [false, false, true] })
    expect(gradeDragText(q, zones('', '', ''))).toEqual({ fraction: 0, answered: false, good: [false, false, false] })
    expect(gradeDragText(q, [])).toEqual({ fraction: 0, answered: false, good: [] })
  })
})

describe('points', () => {
  it('note explicite, sinon somme des poids pour un cloze, sinon 0', () => {
    expect(points(question('multichoice', qt('?') + '<defaultgrade>2.5</defaultgrade>'))).toBe(2.5)
    expect(points(question('cloze', qt('{1:SA:=a} {3:SA:=b}')))).toBe(4)
    expect(points(question('cloze', qt('{1:SA:=a} {3:SA:=b}') + '<defaultgrade>10</defaultgrade>'))).toBe(10)
    expect(points(question('multichoice', qt('?')))).toBe(0)
    expect(points(question('multichoice', qt('?') + '<defaultgrade>abc</defaultgrade>'))).toBe(0)
  })
})
