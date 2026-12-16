import { describe, expect, it } from 'vitest'
import { parseCloze, renderCloze, renderClozeInputs } from '../src/cloze'

describe('parseCloze', () => {
  it('lit poids, type et options d’un menu', () => {
    const [p] = parseCloze('Capitale : {2:MULTICHOICE:=Paris#bravo~Lyon~%50%Nice#presque}.')
    expect(p.weight).toBe(2)
    expect(p.kind).toBe('mc')
    expect(p.raw).toBe('{2:MULTICHOICE:=Paris#bravo~Lyon~%50%Nice#presque}')
    expect(p.options).toEqual([
      { fraction: 100, text: 'Paris', feedback: 'bravo' },
      { fraction: 0, text: 'Lyon', feedback: '' },
      { fraction: 50, text: 'Nice', feedback: 'presque' },
    ])
  })

  it('poids absent : 1', () => {
    expect(parseCloze('{:SA:=oui}')[0].weight).toBe(1)
  })

  it('fractions négatives et décimales', () => {
    const [p] = parseCloze('{1:MR:=a~%-50%b~%33.33333%c}')
    expect(p.options.map((o) => o.fraction)).toEqual([100, -50, 33.33333])
  })

  it.each([
    ['MULTICHOICE', 'mc'],
    ['MC', 'mc'],
    ['MCV', 'mc'],
    ['MCH', 'mc'],
    ['MCS', 'mc'],
    ['MULTIRESPONSE', 'mr'],
    ['MR', 'mr'],
    ['MRH', 'mr'],
    ['SHORTANSWER', 'sa'],
    ['SA', 'sa'],
    ['MW', 'sa'],
    ['SAC', 'sa'],
    ['NUMERICAL', 'nm'],
    ['NM', 'nm'],
  ])('code %s : type %s', (code, kind) => {
    expect(parseCloze(`{1:${code}:=x}`)[0].kind).toBe(kind)
  })

  it('ignore les codes inconnus mais garde les autres trous', () => {
    const parts = parseCloze('{1:FOO:=a} puis {1:SA:=b}')
    expect(parts).toHaveLength(1)
    expect(parts[0].options[0].text).toBe('b')
  })

  it('texte sans trou : liste vide', () => {
    expect(parseCloze('Rien ici {pas de syntaxe} 1:SA:=a')).toEqual([])
  })

  it('échappements \\~ \\# \\} dans le texte et la rétroaction', () => {
    const [p] = parseCloze('{1:SA:=a\\~b\\#c\\}d#note \\~ et \\#}')
    expect(p.options).toHaveLength(1)
    expect(p.options[0].text).toBe('a~b#c}d')
    expect(p.options[0].feedback).toBe('note ~ et #')
  })

  it('un \\} n’arrête pas le trou, un } non échappé si', () => {
    const parts = parseCloze('{1:SA:=x\\}y} fin }')
    expect(parts).toHaveLength(1)
    expect(parts[0].raw).toBe('{1:SA:=x\\}y}')
  })

  it('ignore les options vides (~ en trop)', () => {
    const [p] = parseCloze('{1:MC:~=a~~b~}')
    expect(p.options.map((o) => o.text)).toEqual(['a', 'b'])
  })

  it('numérique : la tolérance reste dans le texte de la réponse', () => {
    const [p] = parseCloze('{1:NM:=3.5:0.1}')
    expect(p.options[0]).toMatchObject({ fraction: 100, text: '3.5:0.1' })
  })

  it('plusieurs trous : ordre du texte', () => {
    const parts = parseCloze('{1:SA:=un} {3:NM:=2} {1:MC:=a~b}')
    expect(parts.map((p) => [p.kind, p.weight])).toEqual([['sa', 1], ['nm', 3], ['mc', 1]])
  })
})

describe('renderCloze', () => {
  it('sans corrigé : un menu montre ses choix, une réponse courte un blanc', () => {
    const out = renderCloze('A {1:MC:=Paris~Lyon} B {1:SA:=x} C {1:NM:=2:0.1}', false)
    expect(out).toContain('<span class="cloze blank">( Paris / Lyon )</span>')
    expect(out.match(/__________/g)).toHaveLength(2)
    expect(out).not.toContain('{1:')
    expect(out.startsWith('A ')).toBe(true)
  })

  it('avec corrigé : bonne réponse, partielle (avec %) et mauvaise', () => {
    const out = renderCloze('{1:MC:=Paris~%50%Nice~Lyon}', true)
    expect(out).toContain('<span class="cloze-kind">menu</span>')
    expect(out).toContain('<span class="cloze-opt ok">Paris</span>')
    expect(out).toContain('<span class="cloze-opt part">Nice <small>50 %</small></span>')
    expect(out).toContain('<span class="cloze-opt ">Lyon</span>')
  })

  it('avec corrigé : la rétroaction devient un title, sans balises, guillemets échappés', () => {
    const out = renderCloze('{1:SA:=x#<b>dit</b> "oui"}', true)
    expect(out).toContain('title="dit &quot;oui&quot;"')
  })

  it('numérique avec corrigé : tolérance affichée « ± »', () => {
    expect(renderCloze('{1:NM:=3.5:0.1}', true)).toContain('3.5 ± 0.1')
  })

  it('laisse intact un trou de code inconnu et le texte autour', () => {
    expect(renderCloze('<p>a {1:FOO:=x} b</p>', true)).toBe('<p>a {1:FOO:=x} b</p>')
  })

  it('libellés selon le type', () => {
    expect(renderCloze('{1:MR:=a~b}', true)).toContain('choix multiples')
    expect(renderCloze('{1:SA:=a}', true)).toContain('réponse courte')
    expect(renderCloze('{1:NM:=1}', true)).toContain('numérique')
  })
})

describe('renderClozeInputs', () => {
  it('réponse courte et numérique : champ texte dimensionné (5 à 30)', () => {
    const out = renderClozeInputs('{1:SA:=ab} {1:SA:=' + 'x'.repeat(60) + '} {1:NM:=1234567}')
    expect(out).toContain('<input type="text" class="cz" data-cz="0" size="5" autocomplete="off">')
    expect(out).toContain('data-cz="1" size="30"')
    expect(out).toContain('data-cz="2" size="9"')
  })

  it('MULTICHOICE : liste déroulante avec option vide, valeurs = rang de l’option', () => {
    const out = renderClozeInputs('{1:MC:=<b>Paris</b>~Lyon}')
    expect(out).toContain('<select class="cz" data-cz="0"><option value=""></option>')
    expect(out).toContain('<option value="0">Paris</option>')
    expect(out).toContain('<option value="1">Lyon</option>')
  })

  it('MCV / MCH : boutons radio verticaux / horizontaux', () => {
    const v = renderClozeInputs('{1:MCV:=a~b}')
    expect(v).toContain('class="cz-group v" data-cz="0"')
    expect(v).toContain('<input type="radio" name="cz0" value="1"> b')
    const h = renderClozeInputs('{1:MCH:=a~b}')
    expect(h).toContain('class="cz-group h"')
    expect(h).toContain('type="radio"')
  })

  it('MR : cases à cocher verticales ; MRH horizontales', () => {
    const v = renderClozeInputs('{1:MR:=a~b}')
    expect(v).toContain('cz-group v')
    expect(v).toContain('type="checkbox"')
    expect(v).not.toContain('<select')
    expect(renderClozeInputs('{1:MRH:=a~b}')).toContain('cz-group h')
  })

  it('MCS : ordre aléatoire mais mêmes options et mêmes valeurs', () => {
    const out = renderClozeInputs('{1:MCS:=a~b~c~d~e~f}')
    for (const [k, t] of ['a', 'b', 'c', 'd', 'e', 'f'].entries()) {
      expect(out).toContain(`<option value="${k}">${t}</option>`)
    }
  })

  it('data-cz suit l’ordre de parseCloze, les trous inconnus sont laissés et non comptés', () => {
    const html = '{1:SA:=a} {1:FOO:=z} {1:MC:=a~b} {1:MR:=a~b}'
    const out = renderClozeInputs(html)
    expect(out).toContain('{1:FOO:=z}')
    const ranks = [...out.matchAll(/data-cz="(\d+)"/g)].map((m) => m[1])
    expect(ranks).toEqual(['0', '1', '2'])
    expect(ranks).toHaveLength(parseCloze(html).length)
  })

  it('texte sans trou : inchangé', () => {
    expect(renderClozeInputs('<p>Bonjour</p>')).toBe('<p>Bonjour</p>')
  })
})
