// Aperçu des questions (QuestionPreview), avec et sans corrigé.
// Sans corrigé, c'est la version imprimée remise aux étudiants : aucune réponse ne doit transparaître.
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Question } from '../src/model'
import { parseMoodleXml } from '../src/moodleXml'
import { QuestionPreview } from '../src/Preview'
import { cleanup, mount, text } from './helpers/dom'

const cd = (s: string) => `<![CDATA[${s}]]>`
const qt = (html: string) => `<questiontext format="html"><text>${cd(html)}</text></questiontext>`
const gf = (html: string) => `<generalfeedback format="html"><text>${cd(html)}</text></generalfeedback>`
const ans = (fraction: string | number, t: string, feedback = '', extra = '') =>
  `<answer fraction="${fraction}" format="html"><text>${cd(t)}</text><feedback format="html"><text>${cd(feedback)}</text></feedback>${extra}</answer>`

function question(type: string, body: string): Question {
  return parseMoodleXml(`<quiz><question type="${type}"><name><text>Q</text></name>${body}</question></quiz>`, 'test.xml').questions[0]
}

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const Q = {
  mcSingle: () => question('multichoice', qt('Unité de force ?') + gf('SECRET-GENERAL') + '<single>true</single>' + ans(100, 'Newton', 'SECRET-FB-BON') + ans(0, 'Joule', 'SECRET-FB-MAUVAIS')),
  mcMulti: () => question('multichoice', qt('Vecteurs ?') + '<single>false</single>' + ans(50, 'Force') + ans(50, 'Vitesse') + ans(-100, 'Masse')),
  tf: () => question('truefalse', qt('Vrai ?') + ans(100, 'true', 'SECRET-FB-VRAI') + ans(0, 'false')),
  matching: () =>
    question(
      'matching',
      qt('Associez') +
        `<subquestion format="html"><text>Force</text><answer><text>Newton</text></answer></subquestion>
         <subquestion format="html"><text>Énergie</text><answer><text>Joule</text></answer></subquestion>
         <subquestion format="html"><text></text><answer><text>Pascal</text></answer></subquestion>`,
    ),
  shortanswer: () => question('shortanswer', qt('Capitale ?') + ans(100, 'SECRET-PARIS', 'SECRET-FB-RC')),
  numerical: () =>
    question(
      'numerical',
      qt('Valeur de g ?') + '<unitgradingtype>1</unitgradingtype><unitpenalty>0.1</unitpenalty><showunits>0</showunits>' + '<units><unit><multiplier>1</multiplier><unit_name>m/s²</unit_name></unit><unit><multiplier>100</multiplier><unit_name>cm/s²</unit_name></unit></units>' + ans(100, '9.81', '', '<tolerance>0.05</tolerance>'),
    ),
  cloze: () => question('cloze', qt('<p>Capitale : {1:MULTICHOICE:=Paris#SECRET-FB-CLOZE~Lyon} ; mot : {1:SHORTANSWER:=SECRETMOT} ; nombre : {1:NUMERICAL:=42:1}</p>')),
  ddwtos: () => question('ddwtos', qt('<p>Le [[1]] mange la [[2]].</p>') + '<dragbox><text>chat</text><group>1</group></dragbox><dragbox><text>souris</text><group>1</group></dragbox><dragbox><text>chien</text><group>2</group></dragbox>'),
  ddimage: () =>
    question(
      'ddimageortext',
      qt('Placez') +
        `<file name="fond.png" encoding="base64">${PNG}</file>` +
        '<drag><no>1</no><text>Tête</text><draggroup>1</draggroup></drag><drag><no>2</no><text>Pied</text><draggroup>1</draggroup></drag><drag><no>3</no><text>Leurre</text><draggroup>1</draggroup></drag>' +
        '<drop><text>haut</text><no>1</no><choice>1</choice><xleft>1</xleft><ytop>1</ytop></drop><drop><text>bas</text><no>2</no><choice>2</choice><xleft>1</xleft><ytop>50</ytop></drop>',
    ),
  essay: () => question('essay', qt('Expliquez.') + gf('SECRET-GENERAL-COMP')),
}

async function show(q: Question, showAnswers: boolean) {
  const { container } = await mount(<QuestionPreview q={q} showAnswers={showAnswers} />)
  return container
}

/** Simule le chargement de l'image de fond pour que les zones apparaissent. */
async function loadImage(c: Element) {
  const img = c.querySelector('.ddi img')
  if (img) await act(async () => void img.dispatchEvent(new Event('load')))
}

/** Aucun marqueur de corrigé : classes de bonne réponse, pourcentages, rétroaction générale. */
function expectNoKey(c: Element) {
  expect(c.querySelector('.ok, .part, .neg, .frac, .fb, .general, .cloze-opt')).toBeNull()
  expect(c.innerHTML).not.toMatch(/SECRET/)
  expect(text(c)).not.toMatch(/\d+ %/)
}

beforeAll(() => {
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

describe('QuestionPreview — avec corrigé', () => {
  it('choix multiple : bonne réponse marquée, pourcentage, rétroactions par réponse et générale', async () => {
    const c = await show(Q.mcSingle(), true)
    const items = [...c.querySelectorAll('ul.answers li')]
    expect(items).toHaveLength(2)
    expect(items[0].className).toBe('ok')
    expect(text(items[0])).toContain('100 %')
    expect(text(items[0])).toContain('SECRET-FB-BON')
    expect(text(c.querySelector('.general'))).toContain('SECRET-GENERAL')
    expect(text(items[0].querySelector('.mark'))).toBe('○')
  })

  it('choix multiple à réponses multiples : partiel, négatif et cases carrées', async () => {
    const c = await show(Q.mcMulti(), true)
    const items = [...c.querySelectorAll('ul.answers li')]
    expect(items.map((li) => li.className)).toEqual(['part', 'part', 'neg'])
    expect(text(items[2])).toContain('-100 %')
    expect(text(items[0].querySelector('.mark'))).toBe('☐')
  })

  it('vrai/faux : libellés traduits', async () => {
    const c = await show(Q.tf(), true)
    expect([...c.querySelectorAll('ul.answers li .grow > .html:first-child')].map((x) => text(x))).toEqual(['Vrai', 'Faux'])
    expect(c.querySelector('li.ok')).not.toBeNull()
  })

  it('appariement : chaque ligne montre sa réponse', async () => {
    const c = await show(Q.matching(), true)
    expect([...c.querySelectorAll('td.ok')].map((td) => text(td))).toEqual(['Newton', 'Joule', 'Pascal'])
  })

  it('réponse courte : réponses, pourcentages et rétroactions', async () => {
    const c = await show(Q.shortanswer(), true)
    expect(text(c)).toContain('SECRET-PARIS')
    expect(text(c)).toContain('SECRET-FB-RC')
    expect(text(c)).toContain('100 %')
  })

  it('numérique : tolérance et unités avec multiplicateur et pénalité', async () => {
    const c = await show(Q.numerical(), true)
    expect(text(c)).toContain('9.81 ± 0.05')
    expect(text(c)).toContain('Unités : m/s² · cm/s² (× 100) — exigée, pénalité 0.1')
  })

  it('cloze : options marquées, rétroaction en infobulle', async () => {
    const c = await show(Q.cloze(), true)
    const ok = [...c.querySelectorAll('.cloze-opt.ok')].map((x) => text(x))
    expect(ok).toEqual(['Paris', 'SECRETMOT', '42 ± 1'])
    expect(c.querySelector('.cloze-opt.ok')!.getAttribute('title')).toBe('SECRET-FB-CLOZE')
  })

  it('glisser-déposer sur texte : chaque zone montre son choix, le distracteur est grisé', async () => {
    const c = await show(Q.ddwtos(), true)
    expect([...c.querySelectorAll('.preview > .html .cloze-opt.ok')].map((x) => text(x))).toEqual(['chat', 'souris'])
    const chips = [...c.querySelectorAll('.drag-chip')]
    expect(chips.map((x) => x.classList.contains('off'))).toEqual([false, false, true])
    expect(text(chips[2])).toBe('chien g2')
  })

  it('glisser-déposer sur image : les zones sont remplies avec les étiquettes attendues', async () => {
    const c = await show(Q.ddimage(), true)
    await loadImage(c)
    expect([...c.querySelectorAll('.ddi-drop')].map((d) => text(d))).toEqual(['Tête', 'Pied'])
    expect(c.querySelector('.ddi-drag.spare')).not.toBeNull()
  })

  it('composition : rétroaction générale affichée', async () => {
    const c = await show(Q.essay(), true)
    expect(text(c.querySelector('.general'))).toContain('SECRET-GENERAL-COMP')
  })

  it('type inconnu : avertissement d’aperçu partiel', async () => {
    const c = await show(question('gapselect', qt('Choisissez [[1]]')), true)
    expect(text(c.querySelector('.hint'))).toContain('aperçu partiel')
  })
})

describe('QuestionPreview — sans corrigé (version étudiante imprimée)', () => {
  it('par défaut, le corrigé est affiché', async () => {
    const { container } = await mount(<QuestionPreview q={Q.mcSingle()} />)
    expect(container.querySelector('li.ok')).not.toBeNull()
  })

  it('choix multiple : choix visibles, aucune marque ni rétroaction', async () => {
    const c = await show(Q.mcSingle(), false)
    expect([...c.querySelectorAll('ul.answers li')].map((li) => text(li))).toEqual(['○a.Newton', '○b.Joule'])
    expectNoKey(c)
  })

  it('choix multiple à réponses multiples : aucun pourcentage, même négatif', async () => {
    const c = await show(Q.mcMulti(), false)
    expectNoKey(c)
    expect(text(c)).not.toContain('-100')
  })

  it('vrai/faux', async () => {
    const c = await show(Q.tf(), false)
    expect([...c.querySelectorAll('ul.answers li .grow > .html:first-child')].map((x) => text(x))).toEqual(['Vrai', 'Faux'])
    expectNoKey(c)
  })

  it('appariement : lignes vides, choix triés sans indiquer les paires, sous-question vide masquée', async () => {
    const c = await show(Q.matching(), false)
    const rows = [...c.querySelectorAll('table.matching tr')]
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => text(r.querySelector('td.blank')) === '______________')).toBe(true)
    expect(text(c.querySelector('p.choices'))).toBe('Choix : Joule · Newton · Pascal')
    expectNoKey(c)
  })

  it('réponse courte : seulement une ligne à remplir', async () => {
    const c = await show(Q.shortanswer(), false)
    expect(text(c.querySelector('p.blank'))).toBe('Réponse : ______________________')
    expect(c.querySelector('ul.answers')).toBeNull()
    expectNoKey(c)
  })

  it('numérique : ni réponse, ni tolérance, ni liste des unités', async () => {
    const c = await show(Q.numerical(), false)
    expect(text(c)).not.toContain('9.81')
    expect(text(c)).not.toContain('Unités')
    expectNoKey(c)
  })

  it('cloze : trous vides, menus sans marque', async () => {
    const c = await show(Q.cloze(), false)
    expect(text(c)).toContain('( Paris / Lyon )')
    expect(text(c)).not.toContain('SECRETMOT')
    expect(text(c)).not.toContain('42')
    expect(c.querySelectorAll('.cloze.blank')).toHaveLength(3)
    expectNoKey(c)
  })

  it('glisser-déposer sur texte : zones vides, tous les choix listés sans distinguer le distracteur', async () => {
    const c = await show(Q.ddwtos(), false)
    expect(text(c.querySelector('.preview > .html'))).toBe('Le __________ mange la __________.')
    expect(c.querySelector('.drag-chip.off')).toBeNull()
    expect([...c.querySelectorAll('.drag-chip')].map((x) => text(x))).toEqual(['chat g1', 'souris g1', 'chien g2'])
    expectNoKey(c)
  })

  it('glisser-déposer sur image : zones vides, étiquettes toutes proposées, aucun leurre signalé', async () => {
    const c = await show(Q.ddimage(), false)
    await loadImage(c)
    expect([...c.querySelectorAll('.ddi-drop')].map((d) => text(d))).toEqual(['', ''])
    expect([...c.querySelectorAll('.ddi-drag')].map((d) => text(d))).toEqual(['Tête', 'Pied', 'Leurre'])
    expect(c.querySelector('.ddi-drag.spare')).toBeNull()
  })

  // Régression : sans corrigé, l'aperçu passe done={true} en mode 'student' pour figer les étiquettes ; DdBoard mettait
  // alors title="Réponse attendue : Tête" sur chaque zone (invisible à l'impression, mais lisible au survol et dans le HTML).
  it('glisser-déposer sur image : aucune infobulle « Réponse attendue » sans corrigé', async () => {
    const c = await show(Q.ddimage(), false)
    await loadImage(c)
    const titles = [...c.querySelectorAll('.ddi-drop')].map((d) => d.getAttribute('title') ?? '')
    expect(titles.join(' ')).not.toContain('Tête')
  })

  // Régression : ces mêmes zones, vides, étaient marquées fausses (cadre rouge sur la copie imprimée).
  it('glisser-déposer sur image : zones ni justes ni fausses sans corrigé', async () => {
    const c = await show(Q.ddimage(), false)
    await loadImage(c)
    expect(c.querySelectorAll('.ddi-drop')).toHaveLength(2)
    expect(c.querySelector('.ddi-drop.bad, .ddi-drop.ok')).toBeNull()
  })

  it('composition : pas de rétroaction générale', async () => {
    const c = await show(Q.essay(), false)
    expectNoKey(c)
  })

  it('passer d’avec à sans corrigé retire le corrigé (rendu mémorisé)', async () => {
    const q = Q.ddwtos()
    const m = await mount(<QuestionPreview q={q} showAnswers />)
    expect(m.container.querySelector('.cloze-opt.ok')).not.toBeNull()
    await m.rerender(<QuestionPreview q={q} showAnswers={false} />)
    expect(m.container.querySelector('.cloze-opt')).toBeNull()
    expect(text(m.container)).not.toMatch(/Le chat/)
  })
})
