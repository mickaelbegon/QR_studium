import { describe, expect, it } from 'vitest'
import { renderMath } from '../src/math'

describe('renderMath', () => {
  it('texte sans formule : renvoyé tel quel', () => {
    const html = '<p>Prix : 5 $ et 6 $, vecteur (a) [b]</p>'
    expect(renderMath(html)).toBe(html)
  })

  it('\\( ... \\) : formule dans le texte, le texte autour est conservé', () => {
    const out = renderMath('<p>Soit \\(x^2\\) positif.</p>')
    expect(out).toContain('class="katex"')
    expect(out).not.toContain('katex-display')
    expect(out).not.toContain('\\(')
    expect(out.startsWith('<p>Soit ')).toBe(true)
    expect(out.endsWith(' positif.</p>')).toBe(true)
  })

  it.each([
    ['\\[ x^2 \\]', 'crochets'],
    ['$$ x^2 $$', 'dollars'],
  ])('%s : formule centrée (%s)', (src) => {
    const out = renderMath(`<p>${src}</p>`)
    expect(out).toContain('katex-display')
    expect(out).not.toContain('$$')
    expect(out).not.toContain('\\[')
  })

  it('plusieurs formules de natures différentes dans un même texte', () => {
    const out = renderMath('\\(a\\) et $$b$$ et \\[c\\]')
    expect(out.match(/class="katex"/g)).toHaveLength(3)
    expect(out.match(/katex-display/g)).toHaveLength(2)
  })

  it('formule sur plusieurs lignes', () => {
    expect(renderMath('\\[\na +\nb\n\\]')).toContain('katex-display')
  })

  it('les balises et entités glissées par l’éditeur HTML sont retirées du TeX', () => {
    const out = renderMath('\\(a<b>x</b> &lt; c<br>d\\)')
    expect(out).toContain('class="katex"')
    expect(out).not.toContain('katex-error')
    expect(out).not.toContain('<b>')
  })

  it('formule invalide : pas d’exception, rendue en erreur lisible', () => {
    const out = renderMath('<p>\\(\\commandeinconnue{x}\\)</p>')
    expect(out).toContain('#cc0000') // KaTeX montre la commande inconnue en rouge
    expect(out).toContain('commandeinconnue')
  })

  it('n’altère pas le contenu des <option> et <textarea>', () => {
    const html = '<select><option>\\(x^2\\)</option></select><textarea>$$y$$</textarea>'
    expect(renderMath(html)).toBe(html)
  })

  it('rend la formule hors de l’option mais pas dedans', () => {
    const out = renderMath('\\(a\\)<option>\\(b\\)</option>')
    expect(out).toContain('class="katex"')
    expect(out).toContain('<option>\\(b\\)</option>')
  })
})
