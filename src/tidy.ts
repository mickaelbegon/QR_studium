// Nettoyage de la mise en forme : paragraphes vides, sauts de ligne en trop, paragraphes imbriqués.
// Ces restes de copier-coller ajoutent des lignes blanches autour des réponses dans StudiUM.
import { type Question, type RichText } from './model'

const BLOCKS = new Set(['P', 'DIV', 'LI', 'TD', 'TH', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'UL', 'OL', 'TABLE'])
/** Éléments qui comptent comme du contenu même sans texte. */
const CONTENT = 'img,video,audio,iframe,table,input,select,textarea,svg,math,hr,object,embed,canvas'
const blank = (s: string | null) => !(s ?? '').replace(/[\s ]/g, '')

/** Voisin significatif d'un nœud (les textes faits d'espaces ne comptent pas). */
function sibling(n: Node, dir: 'previousSibling' | 'nextSibling'): Node | null {
  let s = n[dir]
  while (s && s.nodeType === Node.TEXT_NODE && blank(s.textContent)) s = s[dir]
  return s
}
const isBlock = (n: Node | null) => !!n && n.nodeType === Node.ELEMENT_NODE && BLOCKS.has((n as Element).tagName)

/**
 * Retire d'un HTML les paragraphes vides et les sauts de ligne inutiles (en début ou fin de bloc, ou collés à un bloc).
 * Le texte lisible, les images et les sauts de ligne placés au milieu d'un texte ne changent pas.
 * Rend le HTML d'origine, à l'octet près, s'il n'y a rien à retirer.
 */
export function tidyHtml(html: string, o: { keepSpaces?: boolean } = {}): string {
  if (!/<(p|div|br|span)\b/i.test(html)) return html
  const t = document.createElement('template')
  t.innerHTML = html
  const root = t.content
  const text = (n: ParentNode) => (n.textContent ?? '').replace(/[\s ]/g, '')
  const before = text(root)
  const media = root.querySelectorAll(CONTENT).length
  let removed = 0
  for (let again = true; again; ) {
    again = false
    for (const br of [...root.querySelectorAll('br')]) {
      const prev = sibling(br, 'previousSibling')
      const next = sibling(br, 'nextSibling')
      // Saut de ligne sans texte avant ou après lui dans son bloc, ou collé à un paragraphe : il ne sépare rien.
      if (!prev || !next || isBlock(prev) || isBlock(next)) {
        br.remove()
        removed++
        again = true
      }
    }
    for (const el of [...root.querySelectorAll('p,div,span')]) {
      if (blank(el.textContent) && !el.querySelector(CONTENT) && !el.querySelector('br')) {
        el.remove()
        removed++
        again = true
      }
    }
  }
  if (!removed) return html
  // Les retours à la ligne du code source n'ont pas de sens à l'affichage : une seule espace suffit.
  if (!o.keepSpaces) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if ((n.parentElement?.closest('pre') ?? null) !== null) continue
      let v = (n.nodeValue ?? '').replace(/[ \t\r\n]+/g, ' ')
      const parent = n.parentNode
      const edgeBlock = !parent || parent === root || isBlock(parent)
      if (edgeBlock && !sibling(n, 'previousSibling') && !n.previousSibling) v = v.replace(/^ /, '')
      if (edgeBlock && !sibling(n, 'nextSibling') && !n.nextSibling) v = v.replace(/ $/, '')
      // Entre deux paragraphes, l'espace ne sert à rien.
      if (v === ' ' && (isBlock(n.previousSibling) || isBlock(n.nextSibling)) && (edgeBlock || !n.previousSibling || !n.nextSibling)) v = ''
      n.nodeValue = v
    }
  }
  const out = t.innerHTML.trim()
  // Garde-fou : le texte et les médias doivent être exactement ceux d'avant.
  const check = document.createElement('template')
  check.innerHTML = out
  if (text(check.content) !== before || check.content.querySelectorAll(CONTENT).length !== media) return html
  return out
}

/** Remplace un élément par son contenu. */
const unwrap = (el: Element) => el.replaceWith(...el.childNodes)
/** Mise en forme d'un `span` qui a un sens pour le lecteur (souligné, barré, espaces conservés). */
const MEANINGFUL = /text-decoration[^;]*:\s*[^;]*(underline|line-through)|white-space\s*:\s*pre/i

/**
 * Mise en forme superflue d'un choix de réponse : titres (`h1`…`h6`), `div` et `span` de traitement de texte,
 * gras appliqué au choix entier, attributs de paragraphe (`dir`, `style`, `class`), commentaires de Word.
 * Dans StudiUM, ces restes décalent le texte par rapport à la lettre du choix ou changent sa taille.
 * Le texte, les images, l'italique, les indices et les exposants ne changent pas.
 */
export function plainAnswerHtml(html: string): string {
  if (!/<(h[1-6]|div|span|strong|b|font|p\s)|<!--/i.test(html)) return html
  const t = document.createElement('template')
  t.innerHTML = html
  const root = t.content
  const text = (n: ParentNode) => (n.textContent ?? '').replace(/[\s\u00a0]/g, '')
  const before = text(root)
  const media = root.querySelectorAll(CONTENT).length
  let changed = 0
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT)
  const comments: Node[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) comments.push(n)
  for (const c of comments) (c.parentNode?.removeChild(c), changed++)
  for (const el of [...root.querySelectorAll('h1,h2,h3,h4,h5,h6,font,o\\:p')]) (unwrap(el), changed++)
  for (const el of [...root.querySelectorAll('div')]) if (!el.querySelector(CONTENT) || el.attributes.length === 0) (unwrap(el), changed++)
  for (const el of [...root.querySelectorAll('span')]) if (!MEANINGFUL.test(el.getAttribute('style') ?? '')) (unwrap(el), changed++)
  for (const el of [...root.querySelectorAll('strong,b')]) if (text(el) === before && before) (unwrap(el), changed++)
  for (const el of [...root.querySelectorAll('p')]) {
    for (const name of ['dir', 'class', 'lang']) if (el.hasAttribute(name)) (el.removeAttribute(name), changed++)
    const style = el.getAttribute('style')
    if (style !== null && !/text-align\s*:\s*(center|right)/i.test(style)) (el.removeAttribute('style'), changed++)
  }
  if (!changed) return html
  const out = t.innerHTML.trim()
  const check = document.createElement('template')
  check.innerHTML = out
  if (text(check.content) !== before || check.content.querySelectorAll(CONTENT).length !== media) return html
  return out
}

const isHtml = (rt: RichText) => rt.format === 'html' || /^\s*</.test(rt.text)

/** La question avec sa mise en forme nettoyée, ou `null` s'il n'y a rien à nettoyer. */
export function tidyQuestion(q: Question): Question | null {
  const next = structuredClone(q)
  let changed = false
  const fix = (rt: RichText | undefined, keepSpaces = false) => {
    if (!rt || !rt.text || !isHtml(rt)) return
    const text = tidyHtml(rt.text, { keepSpaces })
    if (text !== rt.text) {
      rt.text = text
      changed = true
    }
  }
  for (const f of next.fields) {
    // Le titre est du texte brut ; dans un texte à trous, les espaces font partie des réponses.
    if (f.kind === 'text' && f.tag !== 'name') fix(f.rt, next.type === 'cloze' && f.tag === 'questiontext')
  }
  for (const a of next.answers) {
    // Un choix de réponse est une ligne de texte : aucune mise en forme de traitement de texte n'y a sa place.
    if (a.rt?.text && isHtml(a.rt) && (next.type === 'multichoice' || next.type === 'truefalse')) {
      const plain = plainAnswerHtml(a.rt.text)
      if (plain !== a.rt.text) {
        a.rt.text = plain
        changed = true
      }
    }
    fix(a.rt)
    fix(a.feedback)
  }
  for (const s of next.subquestions) fix(s.rt)
  return changed ? next : null
}
