import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  type FileRef,
  type Question,
  allTexts,
  categoryKey,
  categoryLabel,
  categoryParts,
  comparable,
  emptyRt,
  filePathName,
  fileRefs,
  fold,
  getProp,
  getText,
  mapCategory,
  newQuestion,
  pluginUrl,
  plain,
  qName,
  replaceFileRefs,
  searchText,
  SEP,
  setProp,
  setText,
  splitCategory,
  typeLabel,
  typeShort,
  uid,
} from '../src/model'

const ref = (name: string, path = '/', hash = 'h-' + name): FileRef => ({ name, path, encoding: 'base64', hash })

describe('propriétés et textes d’une question', () => {
  it('getProp/setProp : lit, modifie sur place, ajoute à la fin', () => {
    const q = newQuestion('multichoice', '', 1)
    const n = q.fields.length
    expect(getProp(q, 'single')).toBe('true')
    setProp(q, 'single', 'false')
    expect(getProp(q, 'single')).toBe('false')
    expect(q.fields).toHaveLength(n)
    setProp(q, 'nouvelle', 'x')
    expect(q.fields.at(-1)).toEqual({ kind: 'prop', tag: 'nouvelle', value: 'x' })
    expect(getProp(q, 'absente')).toBeUndefined()
  })

  it('getProp ignore un champ texte de même nom, et inversement', () => {
    const q = newQuestion('description', '', 1)
    expect(getProp(q, 'questiontext')).toBeUndefined()
    expect(getText(q, 'hidden')).toBeUndefined()
    setProp(q, 'questiontext', 'p')
    // Le champ texte existant n'est pas écrasé : une propriété distincte est ajoutée.
    expect(getText(q, 'questiontext')).toEqual(emptyRt())
    expect(getProp(q, 'questiontext')).toBe('p')
  })

  it('getText/setText : remplace le texte riche ou l’ajoute', () => {
    const q = newQuestion('description', '', 1)
    const rt = { format: 'html', text: '<p>x</p>', files: [ref('a.png')] }
    setText(q, 'questiontext', rt)
    expect(getText(q, 'questiontext')).toBe(rt)
    setText(q, 'graderinfo', emptyRt('markdown', 'g'))
    expect(getText(q, 'graderinfo')).toEqual({ format: 'markdown', text: 'g', files: [] })
  })

  it('qName : titre de la question, chaîne vide sans titre', () => {
    const q = newQuestion('description', '', 1)
    expect(qName(q)).toBe('Nouvelle question')
    expect(qName({ ...q, fields: [] })).toBe('')
  })

  it('emptyRt : format html par défaut, format absent possible', () => {
    expect(emptyRt()).toEqual({ format: 'html', text: '', files: [] })
    expect(emptyRt(undefined)).toEqual({ format: 'html', text: '', files: [] })
    expect('format' in { ...emptyRt('plain_text', 'a') }).toBe(true)
  })
})

describe('texte brut et recherche', () => {
  it('plain retire balises, scripts et styles, et décode les entités courantes', () => {
    expect(plain('<p>Le <b>newton</b>&nbsp;(N)</p><script>alert(1)</script><style>p{}</style>')).toBe('Le newton (N)')
    expect(plain('a &lt; b &amp;&amp; c &gt; d &quot;e&quot; &eacute;l&egrave;ve &#233;t&#233;')).toBe('a < b && c > d "e" élève été')
    expect(plain('&Eacute;')).toBe('é')
    expect(plain('&inconnue; reste')).toBe('&inconnue; reste')
    expect(plain('  a\n\n\tb  ')).toBe('a b')
    expect(plain(undefined)).toBe('')
    expect(plain('')).toBe('')
  })

  it('fold enlève accents et majuscules', () => {
    expect(fold('Élève ÇA Où')).toBe('eleve ca ou')
  })

  it('allTexts parcourt champs, réponses, rétroactions et sous-questions', () => {
    const q = newQuestion('multichoice', '', 1)
    q.answers = q.answers.slice(0, 1)
    q.answers[0].rt.text = 'rep'
    q.answers[0].feedback = emptyRt('html', 'fb')
    q.subquestions = [{ k: 'k', rt: emptyRt('html', 'sous'), answer: 'x', extra: [] }]
    const texts = allTexts(q).map((rt) => rt.text)
    expect(texts.slice(-3)).toEqual(['rep', 'fb', 'sous'])
    expect(texts).toContain('Nouvelle question')
  })

  it('searchText cherche aussi dans les étiquettes, l’idnumber, la note et la note de révision', () => {
    const q = newQuestion('matching', '', 1)
    q.tags = ['Pertinence-Haute']
    setProp(q, 'idnumber', 'EX-42')
    q.meta.note = 'À revoir'
    q.subquestions[0].answer = 'Joule'
    q.meta.review = { pertinence: '', direction: '', theme: '', probleme: 'Clé fausse', correction: '', cle: '', doublons: [] }
    const s = searchText(q)
    for (const w of ['pertinence-haute', 'ex-42', 'a revoir', 'joule', 'cle fausse']) expect(s).toContain(w)
  })
})

describe('identifiants', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('uid donne des identifiants distincts', () => {
    const ids = new Set(Array.from({ length: 200 }, uid))
    expect(ids.size).toBe(200)
  })

  it('uid fonctionne sans crypto.randomUUID (page servie hors contexte sécurisé)', () => {
    vi.stubGlobal('crypto', {})
    const a = uid()
    const b = uid()
    expect(a).toMatch(/^id-/)
    expect(a).not.toBe(b)
  })
})

describe('références @@PLUGINFILE@@', () => {
  it('fileRefs décode les noms et s’arrête aux guillemets, espaces, ?, # et >', () => {
    const html = '<img src="@@PLUGINFILE@@/point%20rouge.png"> <a href=\'@@PLUGINFILE@@/sous/doc.pdf?forcedownload=1\'>x</a> @@PLUGINFILE@@/a.png#ancre @@PLUGINFILE@@/b.png>'
    expect(fileRefs(html)).toEqual(['point rouge.png', 'sous/doc.pdf', 'a.png', 'b.png'])
  })

  it('fileRefs garde tel quel un nom mal encodé', () => {
    expect(fileRefs('@@PLUGINFILE@@/100%25.png @@PLUGINFILE@@/50%.png')).toEqual(['100%.png', '50%.png'])
  })

  it('filePathName : chemin + nom, sans barre initiale', () => {
    expect(filePathName(ref('a.png'))).toBe('a.png')
    expect(filePathName(ref('a.png', '/sous/dossier/'))).toBe('sous/dossier/a.png')
  })

  it('replaceFileRefs remplace les fichiers connus et laisse les autres', () => {
    const rt = { text: '', files: [ref('point rouge.png'), ref('b.png', '/sous/')] }
    const html = '<img src="@@PLUGINFILE@@/point%20rouge.png"><img src="@@PLUGINFILE@@/sous/b.png"><img src="@@PLUGINFILE@@/inconnu.png"><img src="@@PLUGINFILE@@/b.png">'
    expect(replaceFileRefs(html, rt, (f) => 'blob:' + f.hash)).toBe('<img src="blob:h-point rouge.png"><img src="blob:h-b.png"><img src="@@PLUGINFILE@@/inconnu.png"><img src="@@PLUGINFILE@@/b.png">')
  })

  it('pluginUrl encode le nom et ajoute la barre initiale manquante', () => {
    expect(pluginUrl(ref('point rouge.png'))).toBe('@@PLUGINFILE@@/point%20rouge.png')
    expect(pluginUrl(ref('é.png', 'sous/'))).toBe('@@PLUGINFILE@@/sous/%C3%A9.png')
  })

  it('pluginUrl puis replaceFileRefs retrouvent le fichier (accents, espaces, sous-dossier)', () => {
    for (const f of [ref('schéma 1.png'), ref('a+b=c.png', '/x/'), ref('#1.png')]) {
      const rt = { text: '', files: [f] }
      expect(replaceFileRefs(`<img src="${pluginUrl(f)}">`, rt, () => 'OK')).toBe('<img src="OK">')
      expect(fileRefs(pluginUrl(f))).toEqual([filePathName(f)])
    }
  })

  // Régression : encodeURIComponent n'encode ni « ( ) » ni « ' », et le chemin n'était pas encodé, alors que la lecture
  // s'arrête à « ) », « ' » et aux espaces : l'image réécrite par l'éditeur n'était plus retrouvée (et Claude.tsx adoptFiles la retirait).
  it('pluginUrl puis fileRefs : noms avec parenthèses, apostrophe ou dossier avec espace', () => {
    for (const f of [ref('schéma (1).png'), ref("l'os.png"), ref('a.png', '/sous dossier/')]) {
      expect(fileRefs(pluginUrl(f))).toEqual([filePathName(f)])
      expect(replaceFileRefs(`<img src="${pluginUrl(f)}">`, { text: '', files: [f] }, () => 'OK')).toBe('<img src="OK">')
    }
  })

  it('fileRefs : parenthèses non encodées d’un XML existant, sans avaler celle de url(…)', () => {
    expect(fileRefs('<img src="@@PLUGINFILE@@/image(1).png">')).toEqual(['image(1).png'])
    expect(fileRefs('<img src="@@PLUGINFILE@@/sch%C3%A9ma%20%281%29.png">')).toEqual(['schéma (1).png'])
    expect(fileRefs('background:url(@@PLUGINFILE@@/fond.png)')).toEqual(['fond.png'])
    expect(fileRefs("background:url('@@PLUGINFILE@@/fond.png')")).toEqual(['fond.png'])
    expect(fileRefs('(voir @@PLUGINFILE@@/a.png)(suite)')).toEqual(['a.png'])
  })
})

describe('chemins de catégorie', () => {
  it('splitCategory : « / » sépare, « // » est une barre littérale, espaces retirés', () => {
    expect(splitCategory('$course$/top/A // B/ C ')).toEqual(['$course$', 'top', 'A / B', 'C'])
    expect(splitCategory('')).toEqual([''])
    expect(splitCategory('A///B')).toEqual(['A/', 'B'])
  })

  it('categoryParts retire le préfixe technique $…$/top', () => {
    expect(categoryParts('$course$/top/A/B')).toEqual(['A', 'B'])
    expect(categoryParts('$module$/top/A')).toEqual(['A'])
    expect(categoryParts('$system$/A')).toEqual(['A'])
    expect(categoryParts('top/A')).toEqual(['A'])
    expect(categoryParts('A/top')).toEqual(['A', 'top'])
    expect(categoryParts('$course$/top')).toEqual(['(Racine)'])
    expect(categoryParts('')).toEqual(['(Sans catégorie)'])
  })

  it('categoryKey et categoryLabel : même catégorie quel que soit le contexte Moodle', () => {
    expect(categoryKey('$course$/top/A/B')).toBe(categoryKey('$module$/top/A/B'))
    expect(categoryKey('$course$/top/A/B')).toBe('A' + SEP + 'B')
    expect(categoryKey('$course$/top/A/B')).not.toBe(categoryKey('$course$/top/A B'))
    expect(categoryLabel('$course$/top/Force // vitesse/Cours 1')).toBe('Force / vitesse › Cours 1')
  })

  it('mapCategory retire les niveaux vidés et garde le préfixe', () => {
    expect(mapCategory('$course$/top/A/B/C', (p) => p.map((x) => (x === 'B' ? '' : x)))).toBe('$course$/top/A/C')
    expect(mapCategory('$course$/A', (p) => [...p, 'Z'])).toBe('$course$/A/Z')
    expect(mapCategory('A/B', (p) => p.reverse())).toBe('B/A')
    // Le chemin réécrit se relit pareil.
    const p = mapCategory('$course$/top/X', () => ['a/b', ' c '])
    expect(categoryParts(p)).toEqual(['a/b', 'c'])
  })
})

describe('types et nouvelles questions', () => {
  it('libellés connus, repli sur le type pour un type inconnu', () => {
    expect(typeLabel('multichoice')).toBe('Choix multiple')
    expect(typeShort('truefalse')).toBe('V/F')
    expect(typeLabel('ordering')).toBe('ordering')
    expect(typeShort('ordering')).toBe('ORDER')
  })

  it('newQuestion prépare des réponses cohérentes selon le type', () => {
    const mc = newQuestion('multichoice', 'c', 3)
    expect(mc.answers.map((a) => a.fraction)).toEqual(['100', '0', '0', '0'])
    expect(new Set(mc.answers.map((a) => a.k)).size).toBe(4)
    expect(mc.meta).toMatchObject({ status: 'brouillon', order: 3 })
    expect(mc.category).toBe('c')
    const tf = newQuestion('truefalse', '', 1)
    expect(tf.answers.map((a) => a.rt.text)).toEqual(['true', 'false'])
    expect(getProp(tf, 'penalty')).toBe('1')
    expect(newQuestion('matching', '', 1).subquestions).toHaveLength(3)
    expect(getProp(newQuestion('description', '', 1), 'defaultgrade')).toBe('0')
    expect(newQuestion('shortanswer', '', 1).answers[0].rt.format).toBe('moodle_auto_format')
  })

  it('comparable ignore identifiants, clés internes et métadonnées', () => {
    const a = newQuestion('matching', 'c', 1)
    const b: Question = structuredClone(a)
    b.id = 'autre'
    b.subquestions.forEach((s, i) => (s.k = 'k' + i))
    b.meta = { ...b.meta, note: 'x', order: 99 }
    expect(comparable(b)).toEqual(comparable(a))
    b.tags = ['t']
    expect(comparable(b)).not.toEqual(comparable(a))
  })
})
