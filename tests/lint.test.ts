import { describe, expect, it } from 'vitest'
import { findDuplicates, lintQuestion, worst, type Issue } from '../src/lint'
import { emptyRt, newQuestion, setProp, setText, type FileRef, type Question } from '../src/model'

const fileRef = (name: string): FileRef => ({ name, path: '/', encoding: 'base64', hash: 'h-' + name })

/** Question de type donné, nommée, avec énoncé et rétroaction générale : saine par défaut. */
function make(type: string, questiontext = 'Quelle est l’unité de la force dans le système international ?'): Question {
  const x = newQuestion(type, 'cat', 0)
  setText(x, 'name', { text: 'Ma question', files: [] })
  setText(x, 'questiontext', emptyRt('html', `<p>${questiontext}</p>`))
  setText(x, 'generalfeedback', emptyRt('html', '<p>Explication.</p>'))
  return x
}
const mc = (): Question => {
  const x = make('multichoice')
  x.answers[0].rt.text = '<p>Le newton</p>'
  x.answers[1].rt.text = '<p>Le joule</p>'
  x.answers[2].rt.text = '<p>Le watt</p>'
  x.answers[3].rt.text = '<p>Le pascal</p>'
  return x
}
const msgs = (x: Question, dup?: Set<string>): string[] => lintQuestion(x, dup).map((i) => i.msg)
const has = (x: Question, part: string, dup?: Set<string>) => msgs(x, dup).some((m) => m.includes(part))

describe('questions saines', () => {
  it('un QCM complet n’a aucune alerte', () => {
    expect(lintQuestion(mc())).toEqual([])
  })
  it('un Vrai/Faux avec rétroaction n’a aucune alerte', () => {
    expect(lintQuestion(make('truefalse'))).toEqual([])
  })
})

describe('général', () => {
  it('signale une question sans nom (erreur), y compris un nom d’espaces', () => {
    const x = mc()
    setText(x, 'name', { text: '   ', files: [] })
    expect(lintQuestion(x).find((i) => i.msg.includes('pas de nom'))?.level).toBe('error')
    expect(has(mc(), 'pas de nom')).toBe(false)
  })
  it('signale un énoncé vide, mais pas un énoncé qui ne contient qu’une image', () => {
    const x = mc()
    setText(x, 'questiontext', emptyRt('html', '<p>&nbsp;</p>'))
    expect(lintQuestion(x).find((i) => i.msg.includes('énoncé est vide'))?.level).toBe('warn')
    setText(x, 'questiontext', emptyRt('html', '<p><img src="@@PLUGINFILE@@/a.png"></p>'))
    x.fields.forEach((f) => f.kind === 'text' && f.tag === 'questiontext' && (f.rt.files = [fileRef('a.png')]))
    expect(has(x, 'énoncé est vide')).toBe(false)
  })
  it('signale l’absence de rétroaction (info) sauf pour cloze, description et composition', () => {
    const x = mc()
    setText(x, 'generalfeedback', emptyRt('html', ''))
    expect(lintQuestion(x).find((i) => i.msg.includes('Aucune rétroaction'))?.level).toBe('info')
    x.answers[1].feedback = emptyRt('html', '<p>Non, c’est le joule.</p>')
    expect(has(x, 'Aucune rétroaction')).toBe(false)
    for (const t of ['essay', 'description']) {
      const y = make(t)
      setText(y, 'generalfeedback', emptyRt('html', ''))
      expect(has(y, 'Aucune rétroaction')).toBe(false)
    }
  })
  it('signale le HTML collé depuis Word, une seule fois même sur plusieurs champs', () => {
    const x = mc()
    x.answers[0].rt.text = '<p class="MsoNormal">Le newton</p>'
    x.answers[1].rt.text = '<p style="mso-margin-top-alt:auto">Le joule</p>'
    expect(msgs(x).filter((m) => m.includes('Word'))).toHaveLength(1)
    expect(has(mc(), 'Word')).toBe(false)
  })
  it('signale un doublon seulement si l’identifiant figure dans l’ensemble fourni', () => {
    const x = mc()
    expect(has(x, 'Doublon', new Set([x.id]))).toBe(true)
    expect(has(x, 'Doublon', new Set(['autre']))).toBe(false)
    expect(has(x, 'Doublon')).toBe(false)
  })
})

describe('fichiers référencés', () => {
  it('signale une image référencée mais absente (erreur)', () => {
    const x = mc()
    setText(x, 'questiontext', emptyRt('html', '<p><img src="@@PLUGINFILE@@/schema.png"> Que voit-on ?</p>'))
    expect(lintQuestion(x).find((i) => i.msg.includes('Image manquante'))?.level).toBe('error')
  })
  it('signale un fichier intégré mais non utilisé (avertissement)', () => {
    const x = mc()
    const qt = emptyRt('html', '<p>Texte sans image pour la question.</p>')
    qt.files = [fileRef('orphelin.png')]
    setText(x, 'questiontext', qt)
    expect(lintQuestion(x).find((i) => i.msg.includes('Fichier inutilisé'))?.level).toBe('warn')
  })
  it('ne dit rien quand l’image référencée est bien intégrée (nom encodé compris)', () => {
    const x = mc()
    const qt = emptyRt('html', '<p><img src="@@PLUGINFILE@@/point%20rouge.png"> Que voit-on ?</p>')
    qt.files = [fileRef('point rouge.png')]
    setText(x, 'questiontext', qt)
    expect(has(x, 'Image manquante')).toBe(false)
    expect(has(x, 'Fichier inutilisé')).toBe(false)
  })
})

describe('choix multiple', () => {
  it('exige un choix à 100 % en réponse unique', () => {
    const x = mc()
    x.answers[0].fraction = '50'
    expect(has(x, 'Aucun choix ne vaut 100')).toBe(true)
  })
  it('exige que les fractions positives totalisent 100 % en réponses multiples', () => {
    const x = mc()
    setProp(x, 'single', 'false')
    x.answers[0].fraction = '50'
    x.answers[1].fraction = '30'
    expect(has(x, 'somme des fractions positives vaut 80 %')).toBe(true)
    x.answers[1].fraction = '50'
    expect(has(x, 'somme des fractions')).toBe(false)
    x.answers[0].fraction = '33.33333'
    x.answers[1].fraction = '33.33333'
    x.answers[2].fraction = '33.33333'
    expect(has(x, 'somme des fractions')).toBe(false)
  })
  it('signale moins de deux choix', () => {
    const x = mc()
    x.answers = x.answers.slice(0, 1)
    expect(has(x, 'Moins de deux choix')).toBe(true)
  })
  it('signale un choix vide avec son numéro, mais pas un choix ne contenant qu’une image', () => {
    const x = mc()
    x.answers[2].rt.text = '<p> </p>'
    expect(has(x, 'Le choix 3 est vide')).toBe(true)
    x.answers[2].rt.text = '<p><img src="@@PLUGINFILE@@/a.png"></p>'
    x.answers[2].rt.files = [fileRef('a.png')]
    expect(has(x, 'est vide')).toBe(false)
  })
  it('signale deux choix identiques à la casse et aux accents près', () => {
    const x = mc()
    x.answers[3].rt.text = '<p>LE NEWTON</p>'
    expect(has(x, 'même texte')).toBe(true)
    expect(has(mc(), 'même texte')).toBe(false)
    const y = mc()
    y.answers[0].rt.text = '<p>Énergie</p>'
    y.answers[1].rt.text = '<p>energie</p>'
    expect(has(y, 'même texte')).toBe(true)
  })
})

describe('vrai/faux', () => {
  it('exige exactement une réponse à 100 %', () => {
    const x = make('truefalse')
    x.answers[1].fraction = '100'
    expect(has(x, 'Vrai/Faux')).toBe(true)
    x.answers[0].fraction = '0'
    x.answers[1].fraction = '0'
    expect(has(x, 'Vrai/Faux')).toBe(true)
  })
})

describe('appariement', () => {
  const matching = (pairs: [string, string][]): Question => {
    const x = make('matching')
    x.subquestions = pairs.map(([t, a], i) => ({ k: 'k' + i, rt: emptyRt('html', t), answer: a, extra: [] }))
    return x
  }
  it('est sain avec trois paires distinctes', () => {
    expect(lintQuestion(matching([['<p>Force</p>', 'N'], ['<p>Énergie</p>', 'J'], ['<p>Puissance</p>', 'W']]))).toEqual([])
  })
  it('exige au moins deux paires renseignées', () => {
    expect(has(matching([['<p>Force</p>', 'N'], ['', '']]), 'au moins deux paires')).toBe(true)
  })
  it('signale une paire sans réponse en citant l’énoncé', () => {
    expect(has(matching([['<p>Force</p>', ''], ['<p>Énergie</p>', 'J'], ['<p>Puissance</p>', 'W']]), '« Force » n’a pas de réponse')).toBe(true)
  })
  it('avertit quand il y a moins de trois réponses distinctes', () => {
    const x = matching([['<p>A</p>', 'N'], ['<p>B</p>', 'N'], ['<p>C</p>', 'J']])
    expect(lintQuestion(x).find((i) => i.msg.includes('moins de trois réponses'))?.level).toBe('warn')
  })
})

describe('cloze', () => {
  const cloze = (text: string): Question => make('cloze', text)
  it('est sain avec des trous bien formés', () => {
    expect(lintQuestion(cloze('Le {1:SHORTANSWER:=newton} mesure la force, le {1:MULTICHOICE:=joule~watt} l’énergie.'))).toEqual([])
  })
  it('signale un énoncé sans aucun trou', () => {
    expect(has(cloze('Aucun trou ici, juste du texte.'), 'aucun trou')).toBe(true)
  })
  it('signale un trou sans bonne réponse, avec son numéro', () => {
    const x = cloze('Un {1:SHORTANSWER:=oui} puis {1:MULTICHOICE:a~b~c} fin.')
    expect(has(x, 'le trou 2 n’a aucune bonne réponse')).toBe(true)
    expect(has(x, 'le trou 1')).toBe(false)
  })
  it('accepte pour un choix multiple (MR) des fractions partielles positives', () => {
    expect(has(cloze('Choisir {1:MULTIRESPONSE:%50%a~%50%b~c} ici.'), 'aucune bonne réponse')).toBe(false)
  })
  it('avertit d’un menu à un seul choix', () => {
    expect(has(cloze('Choisir {1:MULTICHOICE:=seul} ici.'), 'qu’un seul choix')).toBe(true)
  })
  it('signale un trou mal formé (accolade non fermée)', () => {
    expect(has(cloze('Bon {1:SHORTANSWER:=a} puis mauvais {1:SHORTANSWER:=b'), 'mal formé')).toBe(true)
    expect(has(cloze('Bon {1:SHORTANSWER:=a} seul.'), 'mal formé')).toBe(false)
  })
  it('n’exige pas de rétroaction pour un cloze', () => {
    const x = cloze('Le {1:SHORTANSWER:=newton}.')
    setText(x, 'generalfeedback', emptyRt('html', ''))
    expect(has(x, 'Aucune rétroaction')).toBe(false)
  })
})

describe('réponse courte et numérique', () => {
  const answer = (type: string, fraction: string): Question => {
    const x = make(type)
    x.answers = [{ k: 'a', fraction, rt: emptyRt('moodle_auto_format', 'newton'), extra: [] }]
    return x
  }
  it.each(['shortanswer', 'numerical'])('%s exige une réponse à 100 %%', (type) => {
    expect(has(answer(type, '50'), 'Aucune réponse ne vaut 100')).toBe(true)
    expect(has(answer(type, '100'), 'Aucune réponse ne vaut 100')).toBe(false)
  })
})

describe('findDuplicates et worst', () => {
  it('repère les questions de même type au même énoncé (casse et accents ignorés)', () => {
    const a = make('multichoice', 'Quelle est l’unité de l’énergie dans le SI ?')
    const b = make('multichoice', 'QUELLE EST L’UNITE DE L’ENERGIE DANS LE SI ?')
    const c = make('multichoice', 'Une question tout à fait différente des autres.')
    expect(findDuplicates([a, b, c])).toEqual(new Set([a.id, b.id]))
  })
  it('ne confond pas deux types différents ni des énoncés trop courts', () => {
    const a = make('multichoice', 'Quelle est l’unité de l’énergie dans le SI ?')
    const b = make('truefalse', 'Quelle est l’unité de l’énergie dans le SI ?')
    expect(findDuplicates([a, b]).size).toBe(0)
    expect(findDuplicates([make('multichoice', 'Court ?'), make('multichoice', 'Court ?')]).size).toBe(0)
  })
  it('worst rend la gravité maximale, et null s’il n’y a que des infos', () => {
    const i = (level: Issue['level']): Issue => ({ level, msg: '' })
    expect(worst([i('info'), i('warn'), i('error')])).toBe('error')
    expect(worst([i('info'), i('warn')])).toBe('warn')
    expect(worst([i('info')])).toBeNull()
    expect(worst([])).toBeNull()
  })
})
