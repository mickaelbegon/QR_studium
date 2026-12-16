import { describe, expect, it } from 'vitest'
import { emptyRt, getText, newQuestion, setText, type Question } from '../src/model'
import { plainAnswerHtml, tidyHtml, tidyQuestion } from '../src/tidy'

const html = (text: string) => emptyRt('html', text)

describe('tidyHtml', () => {
  it('retire les paragraphes vides (y compris espaces insécables) et ceux qui ne contiennent qu’un saut de ligne', () => {
    expect(tidyHtml('<p>Texte</p><p>&nbsp;</p><p><br></p><p></p>')).toBe('<p>Texte</p>')
  })
  it('retire les sauts de ligne en début, en fin de bloc ou collés à un paragraphe', () => {
    expect(tidyHtml('<p><br>Texte<br></p>')).toBe('<p>Texte</p>')
    expect(tidyHtml('<p>Un</p><br><p>Deux</p>')).toBe('<p>Un</p><p>Deux</p>')
  })
  it('garde les sauts de ligne placés au milieu d’un texte', () => {
    const s = '<p>Ligne 1<br>Ligne 2</p><p></p>'
    expect(tidyHtml(s)).toBe('<p>Ligne 1<br>Ligne 2</p>')
  })
  it('rend le HTML d’origine à l’identique s’il n’y a rien à retirer', () => {
    const s = '<p>Texte</p>\n<p>Suite  avec  espaces</p>'
    expect(tidyHtml(s)).toBe(s)
    expect(tidyHtml('Texte brut sans balise')).toBe('Texte brut sans balise')
  })
  it('conserve les images, vidéos et tableaux même sans texte, et les références @@PLUGINFILE@@', () => {
    const r = tidyHtml('<p><img src="@@PLUGINFILE@@/sch%C3%A9ma.png" alt=""></p><p>&nbsp;</p><div><video src="@@PLUGINFILE@@/v.mp4"></video></div>')
    expect(r).toContain('<img src="@@PLUGINFILE@@/sch%C3%A9ma.png"')
    expect(r).toContain('<video src="@@PLUGINFILE@@/v.mp4">')
    expect(r).not.toContain('&nbsp;')
  })
  it('ne touche pas au texte ni aux formules (\\( … \\), $$ … $$, entités)', () => {
    const r = tidyHtml('<p>Soit \\(x &lt; y\\) et $$E = mc^2$$ avec «&nbsp;guillemets&nbsp;»</p><p>&nbsp;</p>')
    expect(r).toBe('<p>Soit \\(x &lt; y\\) et $$E = mc^2$$ avec «&nbsp;guillemets&nbsp;»</p>')
  })
  it('conserve un span qui contient une image ou un saut de ligne', () => {
    expect(tidyHtml('<p>a</p><span><img src="@@PLUGINFILE@@/a.png"></span><p></p>')).toContain('<span><img src="@@PLUGINFILE@@/a.png"></span>')
  })
  it('replie les retours à la ligne du code source en une espace, sauf dans <pre>', () => {
    const r = tidyHtml('<p>Un\n   deux</p><p></p><pre>a\n  b</pre>')
    expect(r).toBe('<p>Un deux</p><pre>a\n  b</pre>')
  })
  it('garde toutes les espaces avec keepSpaces (texte à trous)', () => {
    const s = '<p>Un  deux</p><p></p>'
    expect(tidyHtml(s, { keepSpaces: true })).toBe('<p>Un  deux</p>')
    expect(tidyHtml(s)).toBe('<p>Un deux</p>')
  })
  it('est idempotent', () => {
    const once = tidyHtml('<p><br>Un\n deux</p><p>&nbsp;</p><div><br></div><p>Fin<br></p>')
    expect(tidyHtml(once)).toBe(once)
  })
})

describe('plainAnswerHtml', () => {
  it('retire titres, div, span et police de traitement de texte, en gardant le texte', () => {
    expect(plainAnswerHtml('<h2>Le newton</h2>')).toBe('Le newton')
    expect(plainAnswerHtml('<div><span style="font-size:12pt">Le newton</span></div>')).toBe('Le newton')
    expect(plainAnswerHtml('<font face="Arial">Le newton</font>')).toBe('Le newton')
  })
  it('retire le gras appliqué au choix entier, mais pas un gras partiel', () => {
    expect(plainAnswerHtml('<strong>Le newton</strong>')).toBe('Le newton')
    expect(plainAnswerHtml('<p>Le <strong>newton</strong> exactement</p>')).toBe('<p>Le <strong>newton</strong> exactement</p>')
  })
  it('retire dir, class, lang et style des paragraphes, sauf un alignement centré ou à droite', () => {
    expect(plainAnswerHtml('<p dir="ltr" class="a" lang="fr" style="margin:0">Choix</p>')).toBe('<p>Choix</p>')
    expect(plainAnswerHtml('<p style="text-align: center">Choix</p>')).toBe('<p style="text-align: center">Choix</p>')
  })
  it('conserve italique, indices, exposants, souligné et barré significatifs', () => {
    const s = '<p>H<sub>2</sub>O, m<sup>2</sup>, <em>vrai</em></p>'
    expect(plainAnswerHtml(s)).toBe(s)
    expect(plainAnswerHtml('<span style="text-decoration: underline">souligné</span>')).toBe('<span style="text-decoration: underline">souligné</span>')
  })
  it('retire les commentaires conditionnels de Word', () => {
    expect(plainAnswerHtml('<p>Choix<!--[if gte mso 9]><xml></xml><![endif]--></p>')).toBe('<p>Choix</p>')
  })
  it('conserve les images et leur référence de fichier', () => {
    expect(plainAnswerHtml('<h3><img src="@@PLUGINFILE@@/a.png"> légende</h3>')).toBe('<img src="@@PLUGINFILE@@/a.png"> légende')
  })
  it('rend le HTML d’origine si rien n’est à retirer', () => {
    expect(plainAnswerHtml('Le newton')).toBe('Le newton')
    expect(plainAnswerHtml('<p>Le newton</p>')).toBe('<p>Le newton</p>')
  })
})

describe('tidyQuestion', () => {
  const base = (type = 'multichoice'): Question => {
    const q = newQuestion(type, 'cat', 0)
    setText(q, 'questiontext', html('<p>Énoncé</p><p>&nbsp;</p>'))
    setText(q, 'generalfeedback', html('<p>Explication</p><p><br></p>'))
    return q
  }

  it('nettoie l’énoncé, la rétroaction générale, les choix et leurs rétroactions', () => {
    const q = base()
    q.answers[0].rt = html('<h2>Le newton</h2><p></p>')
    q.answers[0].feedback = html('<p>Oui</p><p>&nbsp;</p>')
    const r = tidyQuestion(q)!
    expect(getText(r, 'questiontext')?.text).toBe('<p>Énoncé</p>')
    expect(getText(r, 'generalfeedback')?.text).toBe('<p>Explication</p>')
    expect(r.answers[0].rt.text).toBe('Le newton')
    expect(r.answers[0].feedback?.text).toBe('<p>Oui</p>')
  })
  it('nettoie aussi les énoncés des paires d’un appariement', () => {
    const q = base('matching')
    q.subquestions = [{ k: 'k', rt: html('<p>Force</p><p>&nbsp;</p>'), answer: 'N', extra: [] }]
    expect(tidyQuestion(q)!.subquestions[0].rt.text).toBe('<p>Force</p>')
  })
  it('rend null quand il n’y a rien à nettoyer', () => {
    const q = newQuestion('multichoice', 'cat', 0)
    setText(q, 'questiontext', html('<p>Propre</p>'))
    expect(tidyQuestion(q)).toBeNull()
  })
  it('ne modifie pas la question reçue', () => {
    const q = base()
    const avant = JSON.stringify(q)
    tidyQuestion(q)
    expect(JSON.stringify(q)).toBe(avant)
  })
  it('ne touche pas au nom, qui est du texte brut', () => {
    const q = base()
    setText(q, 'name', { text: '<p> </p>', files: [] })
    expect(getText(tidyQuestion(q)!, 'name')?.text).toBe('<p> </p>')
  })
  it('ne touche pas aux textes qui ne sont pas du HTML', () => {
    const q = newQuestion('shortanswer', 'cat', 0)
    setText(q, 'questiontext', emptyRt('markdown', 'Texte<p></p>'))
    expect(tidyQuestion(q)).toBeNull()
  })
  it('n’enlève la mise en forme de choix que pour QCM et Vrai/Faux', () => {
    const q = base('shortanswer')
    q.answers = [{ k: 'a', fraction: '100', rt: html('<h2>newton</h2>'), extra: [] }]
    expect(tidyQuestion(q)!.answers[0].rt.text).toBe('<h2>newton</h2>')
  })
  it('conserve les références de fichiers, formules et trous cloze', () => {
    const q = base('cloze')
    setText(q, 'questiontext', html('<p><img src="@@PLUGINFILE@@/a.png"> Calculer \\(x^2\\) : {2:NUMERICAL:=4:0.1#bien~%50%3} </p><p>&nbsp;</p>'))
    const r = tidyQuestion(q)!
    expect(getText(r, 'questiontext')?.text).toBe('<p><img src="@@PLUGINFILE@@/a.png"> Calculer \\(x^2\\) : {2:NUMERICAL:=4:0.1#bien~%50%3} </p>')
  })
  it('garde les espaces multiples des trous cloze dans l’énoncé, mais pas ailleurs', () => {
    const q = base('cloze')
    setText(q, 'questiontext', html('<p>{1:SHORTANSWER:=deux  mots}</p><p></p>'))
    setText(q, 'generalfeedback', html('<p>a  b</p><p></p>'))
    const r = tidyQuestion(q)!
    expect(getText(r, 'questiontext')?.text).toBe('<p>{1:SHORTANSWER:=deux  mots}</p>')
    expect(getText(r, 'generalfeedback')?.text).toBe('<p>a b</p>')
  })
  it('est idempotent : nettoyer deux fois revient à nettoyer une fois', () => {
    const q = base()
    q.answers[0].rt = html('<div><span style="x:y"><strong>Le newton</strong></span></div><p></p>')
    q.answers[1].rt = html('<p dir="ltr">Le joule<br></p>')
    q.answers[1].feedback = html('<p>Non</p><p>&nbsp;</p>')
    const once = tidyQuestion(q)!
    expect(tidyQuestion(once)).toBeNull()
  })
})
