// Vue étudiant : chaque type de question, remplissage automatique, vérification, note et rétroactions.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Question, setProp } from '../src/model'
import { parseMoodleXml } from '../src/moodleXml'
import { StudentView } from '../src/Student'
import { button, buttonLabels, choose, cleanup, click, clickButton, mount, text, typeIn } from './helpers/dom'

// ---- Construction des questions (XML Moodle synthétique) ----

const cd = (s: string) => `<![CDATA[${s}]]>`
const qt = (html: string) => `<questiontext format="html"><text>${cd(html)}</text></questiontext>`
const gf = (html: string) => `<generalfeedback format="html"><text>${cd(html)}</text></generalfeedback>`
const combined = `<correctfeedback format="html"><text>Bravo combiné</text></correctfeedback>
  <partiallycorrectfeedback format="html"><text>Presque combiné</text></partiallycorrectfeedback>
  <incorrectfeedback format="html"><text>Raté combiné</text></incorrectfeedback>`
const ans = (fraction: string | number, t: string, feedback = '', extra = '') =>
  `<answer fraction="${fraction}" format="html"><text>${cd(t)}</text><feedback format="html"><text>${cd(feedback)}</text></feedback>${extra}</answer>`

function question(type: string, body: string, name = 'Q ' + type): Question {
  const xml = `<?xml version="1.0"?><quiz><question type="${type}"><name><text>${name}</text></name>${body}</question></quiz>`
  return parseMoodleXml(xml, 'test.xml').questions[0]
}

const mcSingle = () =>
  question(
    'multichoice',
    qt('<p>Unité de force ?</p>') +
      gf('Générale MC') +
      combined +
      '<defaultgrade>2</defaultgrade><single>true</single><shuffleanswers>0</shuffleanswers><answernumbering>abc</answernumbering>' +
      ans(100, 'Newton', 'Oui, le newton') +
      ans(0, 'Joule', 'Non, énergie') +
      ans(0, 'Watt', 'Non, puissance'),
  )

const mcMulti = () =>
  question(
    'multichoice',
    qt('<p>Grandeurs vectorielles ?</p>') +
      combined +
      '<defaultgrade>1</defaultgrade><single>false</single><shuffleanswers>0</shuffleanswers><showstandardinstruction>1</showstandardinstruction>' +
      ans(50, 'Force', 'fb force') +
      ans(50, 'Vitesse', 'fb vitesse') +
      ans(-100, 'Masse', 'fb masse') +
      ans(0, 'Temps'),
  )

const tf = () => question('truefalse', qt('La Terre est ronde.') + gf('Générale VF') + '<defaultgrade>1</defaultgrade>' + ans(0, 'false', 'Faux : raté') + ans(100, 'true', 'Vrai : bravo'))

const matching = () =>
  question(
    'matching',
    qt('Associez') +
      combined +
      '<defaultgrade>3</defaultgrade><shuffleanswers>false</shuffleanswers>' +
      `<subquestion format="html"><text>Force</text><answer><text>N</text></answer></subquestion>
       <subquestion format="html"><text>Énergie</text><answer><text>J</text></answer></subquestion>
       <subquestion format="html"><text>Puissance</text><answer><text>W</text></answer></subquestion>
       <subquestion format="html"><text></text><answer><text>Pa</text></answer></subquestion>`,
  )

const shortanswer = () =>
  question('shortanswer', qt('Capitale de la France ?') + gf('Générale RC') + '<defaultgrade>1</defaultgrade><usecase>0</usecase>' + ans(100, 'Par*', 'Bien vu') + ans(50, 'Lyon', 'Ville voisine') + ans(0, '*', 'Non'))

const tol = (t: string) => `<tolerance>${t}</tolerance>`
const units = (...u: [string, string][]) => `<units>${u.map(([n, m]) => `<unit><multiplier>${m}</multiplier><unit_name>${n}</unit_name></unit>`).join('')}</units>`

const numerical = () => question('numerical', qt('g ?') + gf('Générale NUM') + '<defaultgrade>1</defaultgrade>' + ans(100, '9.81', 'Exact', tol('0.1')) + ans(50, '10', 'Arrondi', tol('0')))

/** Unité tapée, notée : pénalité 0,1 si l'unité manque. */
const numUnitTyped = (left = false) =>
  question(
    'numerical',
    qt('Force ?') +
      '<defaultgrade>1</defaultgrade><unitgradingtype>1</unitgradingtype><unitpenalty>0.1</unitpenalty><showunits>0</showunits>' +
      `<unitsleft>${left ? 1 : 0}</unitsleft>` +
      units(['N', '1'], ['kN', '0.001']) +
      ans(100, '500', '', tol('0')),
  )

const numUnitChoice = () =>
  question(
    'numerical',
    qt('Force ?') + '<defaultgrade>1</defaultgrade><unitgradingtype>1</unitgradingtype><unitpenalty>0.1</unitpenalty><showunits>1</showunits><unitsleft>0</unitsleft>' + units(['N', '1'], ['kN', '0.001']) + ans(100, '500', '', tol('0')),
  )

const CLOZE =
  '<p>A {1:MULTICHOICE:=Paris#bien Paris~Lyon#pas Lyon} ' +
  'B {2:MCV:=oui#ok oui~non} ' +
  'C {1:MCH:%50%demi~=plein~faux} ' +
  'D {1:MULTIRESPONSE:%50%alpha~%50%beta~%-100%gamma} ' +
  'E {2:SHORTANSWER:=chat*#miaou~%50%chien} ' +
  'F {1:NUMERICAL:=12:0.5~%50%10:1}</p>'
const cloze = () => question('cloze', qt(CLOZE) + gf('Générale CLOZE'))

const ddwtos = () =>
  question(
    'ddwtos',
    qt('<p>Le [[1]] mange la [[2]].</p>') +
      gf('Générale GDT') +
      '<defaultgrade>2</defaultgrade><shuffleanswers>0</shuffleanswers>' +
      '<dragbox><text>chat</text><group>1</group></dragbox><dragbox><text>souris</text><group>1</group></dragbox><dragbox><text>chien</text><group>1</group></dragbox>',
  )

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const ddimage = () =>
  question(
    'ddimageortext',
    qt('Placez les étiquettes') +
      gf('Générale GDI') +
      '<defaultgrade>2</defaultgrade>' +
      `<file name="fond.png" encoding="base64">${PNG}</file>` +
      '<drag><no>1</no><text>Tête</text><draggroup>1</draggroup></drag>' +
      '<drag><no>2</no><text>Pied</text><draggroup>1</draggroup></drag>' +
      '<drag><no>3</no><text>Leurre</text><draggroup>1</draggroup></drag>' +
      '<drop><text>haut</text><no>1</no><choice>1</choice><xleft>10</xleft><ytop>10</ytop></drop>' +
      '<drop><text>bas</text><no>2</no><choice>2</choice><xleft>10</xleft><ytop>90</ytop></drop>',
  )

const essay = () => question('essay', qt('Expliquez.') + gf('Générale COMP') + '<defaultgrade>5</defaultgrade>')
const description = () => question('description', qt('<p>Texte d’introduction</p>') + '<defaultgrade>0</defaultgrade>')

// ---- Lecture de la vue ----

const state = (c: Element) => text(c.querySelector('.stu-state'))
const grade = (c: Element) => text(c.querySelector('.stu-grade'))
const outcome = (c: Element) => text(c.querySelector('.stu-outcome'))
const choiceInput = (c: Element, label: string) => {
  const l = [...c.querySelectorAll('.stu-answer')].find((x) => text(x).includes(label))
  return l?.querySelector('input') ?? null
}
const answerInput = (c: Element) => c.querySelector<HTMLInputElement>('.stu-typed input')
const verify = (c: Element) => clickButton(c, 'Vérifier')
const fill = (c: Element) => clickButton(c, 'Remplir les bonnes réponses')

async function fillAndCheck(q: Question) {
  const { container } = await mount(<StudentView q={q} />)
  await fill(container)
  await verify(container)
  return container
}

beforeAll(() => {
  // DdBoard observe sa taille ; jsdom n'a pas ResizeObserver.
  if (typeof globalThis.ResizeObserver === 'undefined')
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    )
})
afterEach(cleanup)

describe('StudentView — en-tête et boutons', () => {
  it('affiche le numéro, l’état initial et la note maximale', async () => {
    const { container } = await mount(<StudentView q={mcSingle()} number={7} />)
    expect(text(container.querySelector('.stu-no'))).toBe('Question 7')
    expect(state(container)).toBe('Pas encore répondu')
    expect(grade(container)).toBe('Noté sur 2,00')
    expect(container.querySelector('.stu-outcome')).toBeNull()
    expect(buttonLabels(container)).toEqual(['Vérifier', 'Remplir les bonnes réponses'])
  })

  it('« Remplir » ne valide pas la question à lui seul', async () => {
    const { container } = await mount(<StudentView q={mcSingle()} />)
    await fill(container)
    expect(state(container)).toBe('Pas encore répondu')
    expect(choiceInput(container, 'Newton')!.checked).toBe(true)
    expect(button(container, 'Vérifier')).not.toBeNull()
  })

  it('essay : pas de bouton de remplissage ; la vérification donne « Terminé » sans note', async () => {
    const { container } = await mount(<StudentView q={essay()} />)
    expect(button(container, 'Remplir')).toBeNull()
    expect(container.querySelector('textarea.stu-essay')).not.toBeNull()
    await verify(container)
    expect(state(container)).toBe('Terminé')
    expect(grade(container)).toBe('Noté sur 5,00')
    expect(container.querySelector('.stu-verdict')).toBeNull()
    expect(outcome(container)).toContain('Générale COMP')
    expect(container.querySelector<HTMLTextAreaElement>('textarea')!.disabled).toBe(true)
  })

  it('description : ni bouton, ni note, seulement le texte', async () => {
    const { container } = await mount(<StudentView q={description()} />)
    expect(container.querySelectorAll('button')).toHaveLength(0)
    expect(text(container.querySelector('.stu-no'))).toBe('Description')
    expect(container.querySelector('.stu-grade')).toBeNull()
    expect(text(container)).toContain('Texte d’introduction')
  })
})

describe('StudentView — choix multiple à réponse unique', () => {
  it('remplir puis vérifier : Correct, note maximale, rétroactions', async () => {
    const c = await fillAndCheck(mcSingle())
    expect(state(c)).toBe('Correct')
    expect(grade(c)).toBe('Note de 2,00 sur 2,00')
    const out = outcome(c)
    expect(out).toContain('Correct.')
    expect(out).toContain('Bravo combiné')
    expect(out).toContain('Générale MC')
    expect(out).toContain('La réponse correcte est : Newton')
    expect(text(c.querySelector('.stu-specific'))).toBe('Oui, le newton')
    expect(c.querySelector('.stu-answer.ok')).not.toBeNull()
  })

  it('mauvaise réponse : Incorrect, 0, rétroaction de la réponse choisie seulement', async () => {
    const { container: c } = await mount(<StudentView q={mcSingle()} />)
    await click(choiceInput(c, 'Joule'))
    await verify(c)
    expect(state(c)).toBe('Incorrect')
    expect(grade(c)).toBe('Note de 0,00 sur 2,00')
    expect(outcome(c)).toContain('Raté combiné')
    expect(text(c)).toContain('Non, énergie')
    expect(text(c)).not.toContain('Oui, le newton')
    expect(text(c)).not.toContain('Non, puissance')
  })

  it('réponse unique : choisir un autre choix remplace le précédent', async () => {
    const { container: c } = await mount(<StudentView q={mcSingle()} />)
    await click(choiceInput(c, 'Joule'))
    await click(choiceInput(c, 'Newton'))
    expect(choiceInput(c, 'Joule')!.checked).toBe(false)
    await verify(c)
    expect(state(c)).toBe('Correct')
  })

  it('sans réponse : Non répondue', async () => {
    const { container: c } = await mount(<StudentView q={mcSingle()} />)
    await verify(c)
    expect(state(c)).toBe('Non répondue')
    expect(outcome(c)).toContain('Aucune réponse donnée.')
  })

  it('numérote les choix (abc) et désactive tout après vérification', async () => {
    const { container: c } = await mount(<StudentView q={mcSingle()} />)
    expect([...c.querySelectorAll('.stu-num')].map((x) => x.textContent)).toEqual(['a.', 'b.', 'c.'])
    await verify(c)
    expect([...c.querySelectorAll<HTMLInputElement>('.stu-answer input')].every((i) => i.disabled)).toBe(true)
  })

  it('« Recommencer » remet à zéro', async () => {
    const c = await fillAndCheck(mcSingle())
    await clickButton(c, 'Recommencer')
    expect(state(c)).toBe('Pas encore répondu')
    expect(grade(c)).toBe('Noté sur 2,00')
    expect(c.querySelector('.stu-outcome')).toBeNull()
    expect([...c.querySelectorAll<HTMLInputElement>('.stu-answer input')].some((i) => i.checked)).toBe(false)
    expect(button(c, 'Vérifier')).not.toBeNull()
  })
})

describe('StudentView — choix multiple à réponses multiples', () => {
  it('remplir coche toutes les réponses positives : Correct', async () => {
    const c = await fillAndCheck(mcMulti())
    expect(choiceInput(c, 'Force')!.checked).toBe(true)
    expect(choiceInput(c, 'Vitesse')!.checked).toBe(true)
    expect(choiceInput(c, 'Masse')!.checked).toBe(false)
    expect(choiceInput(c, 'Temps')!.checked).toBe(false)
    expect(state(c)).toBe('Correct')
    expect(grade(c)).toBe('Note de 1,00 sur 1,00')
    expect(outcome(c)).toContain('Les réponses correctes sont : Force ; Vitesse')
  })

  it('consigne standard et cases à cocher', async () => {
    const { container: c } = await mount(<StudentView q={mcMulti()} />)
    expect(text(c.querySelector('.stu-prompt'))).toBe('Veuillez choisir au moins une réponse.')
    expect(choiceInput(c, 'Force')!.type).toBe('checkbox')
  })

  it('une seule bonne réponse : Partiellement correct, 0,50', async () => {
    const { container: c } = await mount(<StudentView q={mcMulti()} />)
    await click(choiceInput(c, 'Force'))
    await verify(c)
    expect(state(c)).toBe('Partiellement correct')
    expect(grade(c)).toBe('Note de 0,50 sur 1,00')
    expect(outcome(c)).toContain('Presque combiné')
    expect(text(c)).toContain('fb force')
  })

  it('une fraction négative annule les points (plancher à 0)', async () => {
    const { container: c } = await mount(<StudentView q={mcMulti()} />)
    await click(choiceInput(c, 'Force'))
    await click(choiceInput(c, 'Masse'))
    await verify(c)
    expect(state(c)).toBe('Incorrect')
    expect(grade(c)).toBe('Note de 0,00 sur 1,00')
    expect(c.querySelector('.stu-answer.bad')).not.toBeNull()
  })

  it('décocher retire la réponse', async () => {
    const { container: c } = await mount(<StudentView q={mcMulti()} />)
    await click(choiceInput(c, 'Force'))
    await click(choiceInput(c, 'Force'))
    await verify(c)
    expect(state(c)).toBe('Non répondue')
  })
})

describe('StudentView — vrai/faux', () => {
  it('Vrai est affiché en premier, même s’il vient après dans le XML', async () => {
    const { container: c } = await mount(<StudentView q={tf()} />)
    expect([...c.querySelectorAll('.stu-answer')].map((x) => text(x))).toEqual(['Vrai', 'Faux'])
    expect(text(c.querySelector('.stu-prompt'))).toBe('Veuillez choisir une réponse.')
  })

  it('remplir puis vérifier : Correct', async () => {
    const c = await fillAndCheck(tf())
    expect(choiceInput(c, 'Vrai')!.checked).toBe(true)
    expect(state(c)).toBe('Correct')
    expect(grade(c)).toBe('Note de 1,00 sur 1,00')
    expect(outcome(c)).toContain('La réponse correcte est : Vrai')
    expect(outcome(c)).toContain('Générale VF')
    expect(text(c)).toContain('Vrai : bravo')
  })

  it('mauvaise réponse : Incorrect avec sa rétroaction', async () => {
    const { container: c } = await mount(<StudentView q={tf()} />)
    await click(choiceInput(c, 'Faux'))
    await verify(c)
    expect(state(c)).toBe('Incorrect')
    expect(text(c)).toContain('Faux : raté')
  })
})

describe('StudentView — appariement', () => {
  const selects = (c: Element) => [...c.querySelectorAll<HTMLSelectElement>('.stu-match select')]
  const rowSelect = (c: Element, label: string) => [...c.querySelectorAll('.stu-match tr')].find((r) => text(r).startsWith(label))!.querySelector('select')!

  it('ignore les sous-questions vides (distracteurs) mais propose leur réponse', async () => {
    const { container: c } = await mount(<StudentView q={matching()} />)
    expect(selects(c)).toHaveLength(3)
    const opts = [...selects(c)[0].options].map((o) => o.value).sort()
    expect(opts).toEqual(['', 'J', 'N', 'Pa', 'W'])
  })

  it('remplir puis vérifier : Correct, 3 sur 3', async () => {
    const c = await fillAndCheck(matching())
    expect(selects(c).map((s) => s.value).sort()).toEqual(['J', 'N', 'W'])
    expect(state(c)).toBe('Correct')
    expect(grade(c)).toBe('Note de 3,00 sur 3,00')
    expect(outcome(c)).toContain('Force → N')
    expect(outcome(c)).toContain('Bravo combiné')
  })

  it('une paire sur trois : Partiellement correct, 1 point', async () => {
    const { container: c } = await mount(<StudentView q={matching()} />)
    await choose(rowSelect(c, 'Force'), 'N')
    await choose(rowSelect(c, 'Énergie'), 'Pa')
    await verify(c)
    expect(state(c)).toBe('Partiellement correct')
    expect(grade(c)).toBe('Note de 1,00 sur 3,00')
    expect(c.querySelectorAll('select.cz-ok')).toHaveLength(1)
    expect(c.querySelectorAll('select.cz-bad')).toHaveLength(2)
  })

  it('aucune paire : Non répondue', async () => {
    const { container: c } = await mount(<StudentView q={matching()} />)
    await verify(c)
    expect(state(c)).toBe('Non répondue')
  })
})

describe('StudentView — réponse courte', () => {
  it('remplir retire le joker et donne Correct', async () => {
    const c = await fillAndCheck(shortanswer())
    expect(answerInput(c)!.value).toBe('Par')
    expect(state(c)).toBe('Correct')
    expect(grade(c)).toBe('Note de 1,00 sur 1,00')
    expect(outcome(c)).toContain('La réponse correcte est : Par*')
    expect(outcome(c)).toContain('Générale RC')
  })

  it('le joker * et la casse sont tolérés', async () => {
    const { container: c } = await mount(<StudentView q={shortanswer()} />)
    await typeIn(answerInput(c), '  paris ')
    await verify(c)
    expect(state(c)).toBe('Correct')
  })

  it('réponse à 50 % : Partiellement correct', async () => {
    const { container: c } = await mount(<StudentView q={shortanswer()} />)
    await typeIn(answerInput(c), 'Lyon')
    await verify(c)
    expect(state(c)).toBe('Partiellement correct')
    expect(grade(c)).toBe('Note de 0,50 sur 1,00')
    expect(answerInput(c)!.className).toBe('cz-part')
  })

  it('réponse attrapée par « * » à 0 % : Incorrect', async () => {
    const { container: c } = await mount(<StudentView q={shortanswer()} />)
    await typeIn(answerInput(c), 'Marseille')
    await verify(c)
    expect(state(c)).toBe('Incorrect')
    expect(answerInput(c)!.className).toBe('cz-bad')
  })

  it('champ vide : Non répondue', async () => {
    const { container: c } = await mount(<StudentView q={shortanswer()} />)
    await typeIn(answerInput(c), '   ')
    await verify(c)
    expect(state(c)).toBe('Non répondue')
  })

  it('« Recommencer » vide le champ', async () => {
    const c = await fillAndCheck(shortanswer())
    await clickButton(c, 'Recommencer')
    expect(answerInput(c)!.value).toBe('')
    expect(answerInput(c)!.disabled).toBe(false)
  })
})

describe('StudentView — numérique', () => {
  it('sans unité : remplir puis vérifier donne Correct', async () => {
    const c = await fillAndCheck(numerical())
    expect(answerInput(c)!.value).toBe('9.81')
    expect(state(c)).toBe('Correct')
    expect(outcome(c)).toContain('La réponse correcte est : 9.81')
    expect(outcome(c)).toContain('Générale NUM')
  })

  it('tolérance : 9,75 est accepté (virgule décimale)', async () => {
    const { container: c } = await mount(<StudentView q={numerical()} />)
    await typeIn(answerInput(c), '9,75')
    await verify(c)
    expect(state(c)).toBe('Correct')
  })

  it('réponse à 50 % et réponse hors tolérance', async () => {
    const { container: c } = await mount(<StudentView q={numerical()} />)
    await typeIn(answerInput(c), '10')
    await verify(c)
    expect(state(c)).toBe('Partiellement correct')
    expect(grade(c)).toBe('Note de 0,50 sur 1,00')
    await clickButton(c, 'Recommencer')
    await typeIn(answerInput(c), '9.5')
    await verify(c)
    expect(state(c)).toBe('Incorrect')
  })

  it('la touche Entrée vérifie', async () => {
    const { container: c } = await mount(<StudentView q={numerical()} />)
    await typeIn(answerInput(c), '9.81')
    const { act } = await import('react')
    await act(async () => {
      answerInput(c)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(state(c)).toBe('Correct')
  })

  it('unité tapée : remplir écrit « 500 N » et donne Correct', async () => {
    const c = await fillAndCheck(numUnitTyped())
    expect(answerInput(c)!.value).toBe('500 N')
    expect(state(c)).toBe('Correct')
    expect(grade(c)).toBe('Note de 1,00 sur 1,00')
  })

  it('unité tapée : autre unité convertie, unité absente pénalisée, unité inconnue refusée', async () => {
    const { container: c } = await mount(<StudentView q={numUnitTyped()} />)
    await typeIn(answerInput(c), '0.5 kN')
    await verify(c)
    expect(state(c)).toBe('Correct')
    await clickButton(c, 'Recommencer')
    await typeIn(answerInput(c), '500')
    await verify(c)
    expect(state(c)).toBe('Partiellement correct')
    expect(grade(c)).toBe('Note de 0,90 sur 1,00')
    await clickButton(c, 'Recommencer')
    await typeIn(answerInput(c), '500 kg')
    await verify(c)
    expect(state(c)).toBe('Incorrect')
  })

  it('unité à gauche : remplir écrit « N 500 » et donne Correct', async () => {
    const c = await fillAndCheck(numUnitTyped(true))
    expect(answerInput(c)!.value).toBe('N 500')
    expect(state(c)).toBe('Correct')
  })

  it('unité choisie dans une liste : remplir choisit l’unité de base', async () => {
    const { container: c } = await mount(<StudentView q={numUnitChoice()} />)
    const unit = c.querySelector<HTMLSelectElement>('.stu-typed select')!
    expect([...unit.options].map((o) => o.value)).toEqual(['', 'N', 'kN'])
    await fill(c)
    expect(answerInput(c)!.value).toBe('500')
    expect(unit.value).toBe('N')
    await verify(c)
    expect(state(c)).toBe('Correct')
    expect(unit.disabled).toBe(true)
  })

  it('unité choisie dans une liste : kN convertit, sans unité la pénalité s’applique', async () => {
    const { container: c } = await mount(<StudentView q={numUnitChoice()} />)
    await typeIn(answerInput(c), '0.5')
    await choose(c.querySelector<HTMLSelectElement>('.stu-typed select'), 'kN')
    await verify(c)
    expect(state(c)).toBe('Correct')
    await clickButton(c, 'Recommencer')
    await typeIn(answerInput(c), '500')
    await verify(c)
    expect(grade(c)).toBe('Note de 0,90 sur 1,00')
  })

  it('unité choisie, placée à gauche : la liste précède le champ', async () => {
    const q = numUnitChoice()
    setProp(q, 'unitsleft', '1')
    const { container: c } = await mount(<StudentView q={q} />)
    const label = c.querySelector('.stu-typed label')!
    const tags = [...label.children].map((e) => e.tagName)
    expect(tags).toEqual(['SELECT', 'INPUT'])
    await fill(c)
    await verify(c)
    expect(state(c)).toBe('Correct')
  })
})

describe('StudentView — cloze', () => {
  const field = <T extends Element>(c: Element, i: number) => c.querySelector<T>(`[data-cz="${i}"]`)!
  const radio = (c: Element, i: number, label: string) => [...field(c, i).querySelectorAll('label')].find((l) => text(l) === label)!.querySelector('input')!

  it('affiche les bons contrôles pour chaque trou et la note = somme des poids', async () => {
    const { container: c } = await mount(<StudentView q={cloze()} />)
    expect(field(c, 0).tagName).toBe('SELECT')
    expect(field(c, 1).querySelectorAll('input[type=radio]')).toHaveLength(2)
    expect(field(c, 1).className).toContain(' v')
    expect(field(c, 2).className).toContain(' h')
    expect(field(c, 3).querySelectorAll('input[type=checkbox]')).toHaveLength(3)
    expect(field(c, 4).tagName).toBe('INPUT')
    expect(field(c, 5).tagName).toBe('INPUT')
    expect(grade(c)).toBe('Noté sur 8,00')
  })

  it('remplir puis vérifier : Correct, 8 sur 8, chaque trou en vert', async () => {
    const c = await fillAndCheck(cloze())
    expect(field<HTMLSelectElement>(c, 0).value).toBe('0')
    expect(radio(c, 1, 'oui').checked).toBe(true)
    expect(radio(c, 2, 'plein').checked).toBe(true)
    expect(radio(c, 2, 'demi').checked).toBe(false)
    expect(radio(c, 3, 'alpha').checked && radio(c, 3, 'beta').checked).toBe(true)
    expect(radio(c, 3, 'gamma').checked).toBe(false)
    expect(field<HTMLInputElement>(c, 4).value).toBe('chat')
    expect(field<HTMLInputElement>(c, 5).value).toBe('12')
    expect(state(c)).toBe('Correct')
    expect(grade(c)).toBe('Note de 8,00 sur 8,00')
    expect(c.querySelectorAll('.cz-ok')).toHaveLength(6)
    expect(outcome(c)).toContain('Générale CLOZE')
    expect(outcome(c)).toContain('Survolez chaque champ')
  })

  it('rétroaction et réponse attendue dans l’infobulle de chaque trou', async () => {
    const { container: c } = await mount(<StudentView q={cloze()} />)
    await choose(field(c, 0), '1')
    await verify(c)
    expect(field(c, 0).getAttribute('title')).toBe('pas Lyon — Réponse attendue : Paris')
    expect(field(c, 0).className).toContain('cz-bad')
    expect(field<HTMLSelectElement>(c, 0).disabled).toBe(true)
  })

  it('poids : seul le premier trou (poids 1) juste donne 1 sur 8', async () => {
    const { container: c } = await mount(<StudentView q={cloze()} />)
    await choose(field(c, 0), '0')
    await verify(c)
    expect(state(c)).toBe('Partiellement correct')
    expect(grade(c)).toBe('Note de 1,00 sur 8,00')
  })

  it('poids et fractions partielles : MCV (2) + MCH 50 % + MR 50 % + SA 50 % (2) + NM 50 %', async () => {
    const { container: c } = await mount(<StudentView q={cloze()} />)
    await click(radio(c, 1, 'oui')) // 2
    await click(radio(c, 2, 'demi')) // 0,5
    await click(radio(c, 3, 'alpha')) // 0,5
    await typeIn(field(c, 4), 'Chien') // 1
    await typeIn(field(c, 5), '10.8') // 0,5 (10 ± 1)
    await verify(c)
    expect(grade(c)).toBe('Note de 4,50 sur 8,00')
    expect(field(c, 2).className).toContain('cz-part')
  })

  it('MULTIRESPONSE : une mauvaise case annule le trou', async () => {
    const { container: c } = await mount(<StudentView q={cloze()} />)
    await click(radio(c, 3, 'alpha'))
    await click(radio(c, 3, 'gamma'))
    await verify(c)
    expect(state(c)).toBe('Incorrect')
    expect(field(c, 3).className).toContain('cz-bad')
  })

  it('NUMERICAL : tolérance du trou', async () => {
    const { container: c } = await mount(<StudentView q={cloze()} />)
    await typeIn(field(c, 5), '12,4')
    await verify(c)
    expect(grade(c)).toBe('Note de 1,00 sur 8,00')
  })

  it('sans réponse : Non répondue', async () => {
    const { container: c } = await mount(<StudentView q={cloze()} />)
    await verify(c)
    expect(state(c)).toBe('Non répondue')
  })

  it('« Recommencer » vide les trous', async () => {
    const c = await fillAndCheck(cloze())
    await clickButton(c, 'Recommencer')
    expect(field<HTMLSelectElement>(c, 0).value).toBe('')
    expect(field<HTMLInputElement>(c, 4).value).toBe('')
    expect(field<HTMLInputElement>(c, 4).disabled).toBe(false)
    expect(c.querySelectorAll('[data-cz] input:checked')).toHaveLength(0)
    expect(state(c)).toBe('Pas encore répondu')
  })

  it('note explicite (defaultgrade) : remise à l’échelle des poids', async () => {
    const q = question('cloze', qt('{1:SA:=a} {3:SA:=b}') + '<defaultgrade>2</defaultgrade>')
    const { container: c } = await mount(<StudentView q={q} />)
    await typeIn(field(c, 1), 'b')
    await verify(c)
    expect(grade(c)).toBe('Note de 1,50 sur 2,00')
  })
})

describe('StudentView — glisser-déposer sur texte', () => {
  const gaps = (c: Element) => [...c.querySelectorAll<HTMLSelectElement>('select[data-dd]')]

  it('chaque zone devient une liste de tous les choix', async () => {
    const { container: c } = await mount(<StudentView q={ddwtos()} />)
    expect(gaps(c)).toHaveLength(2)
    expect([...gaps(c)[0].options].map((o) => text(o))).toEqual(['', 'chat', 'souris', 'chien'])
  })

  it('remplir puis vérifier : Correct, 2 sur 2', async () => {
    const c = await fillAndCheck(ddwtos())
    expect(gaps(c).map((s) => s.value)).toEqual(['1', '2'])
    expect(state(c)).toBe('Correct')
    expect(grade(c)).toBe('Note de 2,00 sur 2,00')
    expect(outcome(c)).toContain('La réponse correcte est : [chat] [souris] [chien]')
    expect(outcome(c)).toContain('Générale GDT')
  })

  it('une zone sur deux : Partiellement correct', async () => {
    const { container: c } = await mount(<StudentView q={ddwtos()} />)
    await choose(gaps(c)[0], '1')
    await choose(gaps(c)[1], '3')
    await verify(c)
    expect(state(c)).toBe('Partiellement correct')
    expect(grade(c)).toBe('Note de 1,00 sur 2,00')
    expect(gaps(c)[1].className).toContain('cz-bad')
  })

  it('choix inversés : Incorrect ; aucun choix : Non répondue', async () => {
    const { container: c } = await mount(<StudentView q={ddwtos()} />)
    await choose(gaps(c)[0], '2')
    await choose(gaps(c)[1], '1')
    await verify(c)
    expect(state(c)).toBe('Incorrect')
    await clickButton(c, 'Recommencer')
    expect(gaps(c).map((s) => s.value)).toEqual(['', ''])
    await verify(c)
    expect(state(c)).toBe('Non répondue')
  })
})

describe('StudentView — glisser-déposer sur image', () => {
  async function loaded(q: Question) {
    const m = await mount(<StudentView q={q} />)
    const { act } = await import('react')
    // jsdom ne charge pas les images : on simule le chargement pour faire apparaître les zones.
    await act(async () => {
      m.container.querySelector('.ddi img')!.dispatchEvent(new Event('load'))
    })
    return m.container
  }
  const drop = (c: Element, i: number) => c.querySelectorAll<HTMLElement>('.ddi-drop')[i]
  const label = (c: Element, t: string) => [...c.querySelectorAll<HTMLButtonElement>('.ddi-drag')].find((b) => text(b) === t)!

  it('remplir puis vérifier : Correct, 2 sur 2', async () => {
    const c = await fillAndCheck(ddimage())
    expect(state(c)).toBe('Correct')
    expect(grade(c)).toBe('Note de 2,00 sur 2,00')
    expect(outcome(c)).toContain('1 → Tête ; 2 → Pied')
    expect(outcome(c)).toContain('Générale GDI')
  })

  it('remplir place les étiquettes dans les zones', async () => {
    const c = await loaded(ddimage())
    await fill(c)
    expect([text(drop(c, 0)), text(drop(c, 1))]).toEqual(['Tête', 'Pied'])
    // Les étiquettes déposées quittent la palette ; le leurre reste.
    expect([...c.querySelectorAll('.ddi-drag')].map((b) => text(b))).toEqual(['Leurre'])
  })

  it('déposer à la main une bonne et une mauvaise étiquette : Partiellement correct', async () => {
    const c = await loaded(ddimage())
    await click(label(c, 'Tête'))
    await click(drop(c, 0))
    await click(label(c, 'Leurre'))
    await click(drop(c, 1))
    await verify(c)
    expect(state(c)).toBe('Partiellement correct')
    expect(grade(c)).toBe('Note de 1,00 sur 2,00')
    expect(drop(c, 0).className).toContain(' ok')
    expect(drop(c, 1).className).toContain(' bad')
  })

  it('sans dépôt : Non répondue ; Recommencer vide les zones', async () => {
    const c = await loaded(ddimage())
    await verify(c)
    expect(state(c)).toBe('Non répondue')
    await clickButton(c, 'Recommencer')
    expect(state(c)).toBe('Pas encore répondu')
  })
})

describe('StudentView — cas limites du remplissage', () => {
  it('glisser-déposer sur texte avec choix mélangés : remplir reste correct', async () => {
    const q = ddwtos()
    setProp(q, 'shuffleanswers', '1')
    const c = await fillAndCheck(q)
    expect(state(c)).toBe('Correct')
  })

  it('réponse courte « *ville* » : remplir tape « ville »', async () => {
    const c = await fillAndCheck(question('shortanswer', qt('?') + ans(100, '*ville*')))
    expect(answerInput(c)!.value).toBe('ville')
    expect(state(c)).toBe('Correct')
  })

  it('numérique dont la clé est écrite avec une virgule', async () => {
    const c = await fillAndCheck(question('numerical', qt('?') + ans(100, '3,5', '', tol('0'))))
    expect(state(c)).toBe('Correct')
  })

  it('cloze : trou à réponse courte avec apostrophe et joker de repli', async () => {
    const c = await fillAndCheck(question('cloze', qt("{1:SA:=l'eau~%50%*}")))
    expect(c.querySelector<HTMLInputElement>('[data-cz="0"]')!.value).toBe("l'eau")
    expect(state(c)).toBe('Correct')
  })

  it('choix unique sans réponse à 100 % : remplir donne la meilleure note possible', async () => {
    const c = await fillAndCheck(question('multichoice', qt('?') + '<defaultgrade>1</defaultgrade><single>true</single>' + ans(50, 'a') + ans(50, 'b')))
    expect(state(c)).toBe('Partiellement correct')
    expect(grade(c)).toBe('Note de 0,50 sur 1,00')
  })

  it('numérique à unité facultative : remplir donne le nombre seul', async () => {
    const q = question('numerical', qt('?') + '<unitgradingtype>0</unitgradingtype><showunits>0</showunits>' + units(['N', '1'], ['kN', '0.001']) + ans(100, '500', '', tol('0')))
    const c = await fillAndCheck(q)
    expect(answerInput(c)!.value).toBe('500')
    expect(state(c)).toBe('Correct')
  })
})

describe('StudentView — écarts avec Moodle corrigés (régressions)', () => {
  // Le premier nombre de la saisie était pris pour la valeur : avec « m2 500 », 2 suivi d'une unité inconnue.
  it('unité à gauche contenant un chiffre (m2) : remplir puis vérifier devrait donner Correct', async () => {
    const q = question('numerical', qt('Aire ?') + '<defaultgrade>1</defaultgrade><unitgradingtype>1</unitgradingtype><unitpenalty>0.1</unitpenalty><showunits>0</showunits><unitsleft>1</unitsleft>' + units(['m2', '1']) + ans(100, '500', '', tol('0')))
    const c = await fillAndCheck(q)
    expect(answerInput(c)!.value).toBe('m2 500')
    expect(state(c)).toBe('Correct')
  })

  // Le réglage <usecase>1</usecase> était ignoré : « paris » était accepté pour « Paris ».
  it('réponse courte sensible à la casse (usecase=1) : « paris » devrait être refusé', async () => {
    const q = question('shortanswer', qt('?') + '<usecase>1</usecase>' + ans(100, 'Paris'))
    const { container: c } = await mount(<StudentView q={q} />)
    await typeIn(answerInput(c), 'paris')
    await verify(c)
    expect(state(c)).toBe('Incorrect')
  })

  // SHORTANSWER_C / SAC / MWC (sensibles à la casse) étaient notés sans tenir compte de la casse.
  it('cloze SHORTANSWER_C : « paris » devrait être refusé pour « Paris »', async () => {
    const q = question('cloze', qt('{1:SHORTANSWER_C:=Paris}'))
    const { container: c } = await mount(<StudentView q={q} />)
    await typeIn(c.querySelector<HTMLInputElement>('[data-cz="0"]'), 'paris')
    await verify(c)
    expect(state(c)).toBe('Incorrect')
  })

  // Deux choix de même texte et de même groupe sont équivalents dans Moodle (comme gradeDd pour les images).
  it('glisser-déposer sur texte : deux choix identiques échangés devraient être acceptés', async () => {
    const q = question('ddwtos', qt('[[1]] et [[2]]') + '<dragbox><text>x</text><group>1</group></dragbox><dragbox><text>x</text><group>1</group></dragbox>')
    const { container: c } = await mount(<StudentView q={q} />)
    const g = [...c.querySelectorAll<HTMLSelectElement>('select[data-dd]')]
    await choose(g[0], '2')
    await choose(g[1], '1')
    await verify(c)
    expect(state(c)).toBe('Correct')
  })
})
