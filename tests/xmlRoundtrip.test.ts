import { describe, expect, it } from 'vitest'
import { getProp, getText, newQuestion, qName, setText } from '../src/model'
import { contentKey, parseMoodleXml, serializeBank, serializeQuestion, signature } from '../src/moodleXml'
import { OTHER, PNG, categoryBlock, questionXml, quiz, roundTrip, tagsXml, write } from './helpers/xml'

const one = (inner: string) => parseMoodleXml(quiz(inner), 't.xml').questions[0]

describe('aller-retour par type de question', () => {
  it('choix multiple : rétroactions combinées, indices et étiquettes', () => {
    const { b } = roundTrip(
      quiz(
        questionXml(
          'multichoice',
          'QCM',
          `<generalfeedback format="html"><text>Bravo</text></generalfeedback>
    <defaultgrade>1.0000000</defaultgrade><penalty>0.3333333</penalty><hidden>0</hidden><idnumber>Q-1</idnumber>
    <single>false</single><shuffleanswers>true</shuffleanswers><answernumbering>abc</answernumbering>
    <correctfeedback format="html"><text>Correct</text></correctfeedback>
    <shownumcorrect/>
    <answer fraction="50" format="html"><text><![CDATA[<p>A</p>]]></text><feedback format="html"><text>fa</text></feedback></answer>
    <answer fraction="50" format="html"><text><![CDATA[<p>B</p>]]></text><feedback format="html"><text></text></feedback></answer>
    <answer fraction="-33.33333" format="html"><text><![CDATA[<p>C</p>]]></text><feedback format="html"><text>non</text></feedback></answer>
    <hint format="html"><text>Pensez-y</text><shownumcorrect/><clearwrong/></hint>
    ${tagsXml('unités', 'id-origine-12')}`,
        ),
      ),
    )
    const q = b.questions[0]
    expect(q.answers.map((a) => a.fraction)).toEqual(['50', '50', '-33.33333'])
    expect(q.answers[0].feedback?.text).toBe('fa')
    expect(getProp(q, 'single')).toBe('false')
    expect(getProp(q, 'shownumcorrect')).toBe('')
    expect(q.tags).toEqual(['unités', 'id-origine-12'])
    // L'indice a des options : il est conservé brut, avec ses sous-éléments.
    expect(q.extra.join('')).toMatch(/<hint format="html">.*<clearwrong\/>.*<\/hint>/s)
  })

  it('vrai/faux : réponses en moodle_auto_format', () => {
    const { b } = roundTrip(
      quiz(
        questionXml(
          'truefalse',
          'VF',
          `<answer fraction="0" format="moodle_auto_format"><text>true</text><feedback format="html"><text>Non</text></feedback></answer>
           <answer fraction="100" format="moodle_auto_format"><text>false</text><feedback format="html"><text>Oui</text></feedback></answer>`,
        ),
      ),
    )
    expect(b.questions[0].answers.map((a) => [a.rt.text, a.rt.format, a.fraction])).toEqual([
      ['true', 'moodle_auto_format', '0'],
      ['false', 'moodle_auto_format', '100'],
    ])
  })

  it('appariement : sous-questions, distracteur sans énoncé et réponse avec caractères spéciaux', () => {
    const { b } = roundTrip(
      quiz(
        questionXml(
          'matching',
          'APP',
          `<shuffleanswers>true</shuffleanswers>
    <subquestion format="html"><text><![CDATA[<p>Force</p>]]></text><answer><text>N</text></answer></subquestion>
    <subquestion format="html"><text><![CDATA[<p>Énergie</p>]]></text><answer><text>J &amp; kJ</text></answer></subquestion>
    <subquestion format="html"><text></text><answer><text>W</text></answer></subquestion>`,
        ),
      ),
    )
    const q = b.questions[0]
    expect(q.subquestions.map((s) => s.answer)).toEqual(['N', 'J & kJ', 'W'])
    expect(q.subquestions[2].rt.text).toBe('')
    expect(q.subquestions[0].rt.format).toBe('html')
  })

  it('réponse courte : plusieurs réponses et usecase', () => {
    const { b } = roundTrip(
      quiz(
        questionXml(
          'shortanswer',
          'RC',
          `<usecase>1</usecase>
    <answer fraction="100" format="moodle_auto_format"><text>Newton</text></answer>
    <answer fraction="50" format="moodle_auto_format"><text>N*</text></answer>`,
        ),
      ),
    )
    expect(getProp(b.questions[0], 'usecase')).toBe('1')
    expect(b.questions[0].answers.map((a) => a.rt.text)).toEqual(['Newton', 'N*'])
    // Une réponse sans rétroaction n'en reçoit pas à l'écriture.
    expect(b.questions[0].answers[0].feedback).toBeUndefined()
  })

  it('numérique : tolérance (réponse) et unités (question) conservées brutes', () => {
    const { b, out } = roundTrip(
      quiz(
        questionXml(
          'numerical',
          'NUM',
          `<answer fraction="100" format="moodle_auto_format"><text>9.81</text><feedback format="html"><text></text></feedback><tolerance>0.05</tolerance></answer>
    <unitgradingtype>0</unitgradingtype>
    <units><unit><multiplier>1</multiplier><unit_name>m/s²</unit_name></unit></units>`,
        ),
      ),
    )
    const q = b.questions[0]
    expect(q.answers[0].extra).toEqual(['<tolerance>0.05</tolerance>'])
    expect(q.extra.join('')).toContain('<unit_name>m/s²</unit_name>')
    expect(getProp(q, 'unitgradingtype')).toBe('0')
    expect(out).toContain('<tolerance>0.05</tolerance>')
  })

  it('composition : modèles de réponse et consignes au correcteur', () => {
    const { b } = roundTrip(
      quiz(
        questionXml(
          'essay',
          'COMP',
          `<responseformat>editor</responseformat><responserequired>1</responserequired><responsefieldlines>15</responsefieldlines>
    <attachments>0</attachments><attachmentsrequired>0</attachmentsrequired>
    <graderinfo format="html"><text><![CDATA[<p>Barème : 3 points</p>]]></text></graderinfo>
    <responsetemplate format="html"><text></text></responsetemplate>`,
        ),
      ),
    )
    const q = b.questions[0]
    expect(getText(q, 'graderinfo')?.text).toBe('<p>Barème : 3 points</p>')
    expect(getText(q, 'responsetemplate')).toEqual({ format: 'html', text: '', files: [] })
    expect(getProp(q, 'responsefieldlines')).toBe('15')
    expect(q.answers).toEqual([])
  })

  it('cloze : la syntaxe des sous-questions passe intacte', () => {
    const cloze = '<p>F = {1:MULTICHOICE:=m·a#Oui~m/a#Non} et g = {2:NUMERICAL:=9.81:0.1} {:SHORTANSWER:=a\\}b~%50%x &lt; y}</p>'
    const { b } = roundTrip(quiz(questionXml('cloze', 'CLOZE', '<penalty>0.3333333</penalty>', cloze)))
    expect(getText(b.questions[0], 'questiontext')?.text).toBe(cloze)
  })

  it('description : sans réponse', () => {
    const { b } = roundTrip(quiz(questionXml('description', 'DESC', '<defaultgrade>0.0000000</defaultgrade>')))
    expect(b.questions[0].type).toBe('description')
    expect(getProp(b.questions[0], 'defaultgrade')).toBe('0.0000000')
  })

  it('glisser-déposer sur texte : les dragbox restent dans l’ordre', () => {
    const { b } = roundTrip(
      quiz(
        questionXml(
          'ddwtos',
          'GDT',
          `<dragbox><text>biceps &amp; co</text><group>1</group></dragbox><dragbox><text>coude</text><group>2</group><infinite/></dragbox>`,
          '<p>Le [[1]] fléchit le [[2]].</p>',
        ),
      ),
    )
    expect(b.questions[0].extra).toHaveLength(2)
    expect(b.questions[0].extra[0]).toContain('biceps &amp; co')
    expect(b.questions[0].extra[1]).toContain('<infinite/>')
  })

  it('glisser-déposer sur image : image de fond, étiquettes et zones', () => {
    const { b, out } = roundTrip(
      quiz(
        questionXml(
          'ddimageortext',
          'GDI',
          `<file name="fond.png" encoding="base64">${PNG}</file>
    <drag><no>1</no><text>Fémur</text><draggroup>1</draggroup></drag>
    <drop><text>A</text><no>1</no><choice>1</choice><xleft>10</xleft><ytop>20</ytop></drop>`,
        ),
      ),
    )
    expect(b.questions[0].extra.map((x) => x.slice(0, 5))).toEqual(['<file', '<drag', '<drop'])
    expect(out).toContain(PNG)
  })

  it('type inconnu : tout ce qui n’est pas compris est réécrit', () => {
    const { b, out } = roundTrip(
      quiz(
        questionXml(
          'ordering',
          'ORD',
          `<layouttype>VERTICAL</layouttype>
    <options mode="x"><opt id="1">a</opt><opt id="2"/></options>
    <answer fraction="1" format="html"><text>Premier</text><custom lang="fr">ici</custom></answer>`,
        ),
      ),
    )
    const q = b.questions[0]
    expect(q.type).toBe('ordering')
    expect(getProp(q, 'layouttype')).toBe('VERTICAL')
    expect(q.extra).toEqual(['<options mode="x"><opt id="1">a</opt><opt id="2"/></options>'])
    expect(q.answers[0].extra).toEqual(['<custom lang="fr">ici</custom>'])
    expect(out).toContain('<question type="ordering">')
  })

  it('l’exemple public reste stable à la deuxième écriture', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const xml = readFileSync(join(__dirname, 'fixtures', 'exemple.xml'), 'utf8')
    const { a, b } = roundTrip(xml, 'exemple.xml')
    expect(b.questions.map(qName)).toEqual(a.questions.map(qName))
  })

  it('toutes les questions créables dans l’application survivent à l’aller-retour', () => {
    const qs = ['multichoice', 'truefalse', 'matching', 'cloze', 'shortanswer', 'description'].map((t, i) => newQuestion(t, '$course$/top/A', i))
    roundTrip(serializeBank(qs, [{ path: '$course$/top/A' }], () => ''))
  })
})

describe('échappement et CDATA', () => {
  it('protège &, < et ]]> dans les textes', () => {
    const text = 'a & b < c ]]> d <![CDATA[ e ]]>'
    const q = newQuestion('description', '', 1)
    setText(q, 'questiontext', { format: 'html', text, files: [] })
    const back = parseMoodleXml(serializeBank([q], [], () => ''), 't').questions[0]
    expect(getText(back, 'questiontext')?.text).toBe(text)
  })

  it('n’utilise pas de CDATA pour un texte sans caractère spécial, guillemets compris', () => {
    const q = one(questionXml('description', 'Dit "bonjour" l’élève'))
    const out = serializeQuestion(q, () => '')
    expect(out).toContain('<text>Dit "bonjour" l’élève</text>')
    expect(qName(parseMoodleXml(quiz(out), 't').questions[0])).toBe('Dit "bonjour" l’élève')
  })

  it('échappe guillemets et chevrons dans les attributs (fraction, format, nom de fichier)', () => {
    const q = one(
      questionXml(
        'multichoice',
        'Q',
        `<answer fraction="100" format="ht&quot;ml"><text>x</text><file name="a &quot;b&quot; &lt;c&gt; &amp; d.png" path="/" encoding="base64">${PNG}</file></answer>`,
      ),
    )
    expect(q.answers[0].rt.format).toBe('ht"ml')
    expect(q.answers[0].rt.files[0].name).toBe('a "b" <c> & d.png')
    const back = parseMoodleXml(serializeBank([q], [], () => PNG), 't').questions[0]
    expect(back.answers[0].rt.files[0].name).toBe('a "b" <c> & d.png')
    expect(back.answers[0].rt.format).toBe('ht"ml')
  })

  it('échappe & et < dans les propriétés simples et les étiquettes', () => {
    const q = one(questionXml('shortanswer', 'Q', `<idnumber>A&amp;B&lt;C</idnumber>${tagsXml('<![CDATA[a<b & c]]>')}`))
    expect(getProp(q, 'idnumber')).toBe('A&B<C')
    expect(q.tags).toEqual(['a<b & c'])
    const back = parseMoodleXml(serializeBank([q], [], () => ''), 't').questions[0]
    expect(getProp(back, 'idnumber')).toBe('A&B<C')
    expect(back.tags).toEqual(['a<b & c'])
  })

  it('un élément brut contenant un CDATA coupé (]]>) se relit à l’identique', () => {
    const { b } = roundTrip(quiz(questionXml('multichoice', 'Q', `<hint format="html"><text><![CDATA[x ]]]]><![CDATA[> y]]></text><shownumcorrect/></hint>`)))
    const hint = new DOMParser().parseFromString(b.questions[0].extra[0], 'text/xml')
    expect(hint.getElementsByTagName('text')[0].textContent).toBe('x ]]> y')
  })

  it('refuse un XML mal formé et un document qui n’est pas un <quiz>', () => {
    expect(() => parseMoodleXml('<quiz><question>', 'cassé.xml')).toThrow(/cassé\.xml.*XML valide/)
    expect(() => parseMoodleXml('<root/>', 'autre.xml')).toThrow(/autre\.xml.*<quiz>/)
  })

  it('un quiz vide donne une banque vide', () => {
    expect(parseMoodleXml('<quiz/>', 'v')).toEqual({ questions: [], categories: [], files: new Map() })
  })
})

describe('fichiers intégrés', () => {
  const withImage = (name: string, data: string, path = '/') =>
    questionXml('description', name, '', `<p><img src="@@PLUGINFILE@@${path}${encodeURIComponent(name)}"></p>`).replace(
      '</text></questiontext>',
      `</text><file name="${name}" path="${path}" encoding="base64">${data}</file></questiontext>`,
    )

  it('déduplique par contenu, même si le nom ou la question diffère', () => {
    const bank = parseMoodleXml(quiz(withImage('a.png', PNG), withImage('b.png', PNG), withImage('c.png', OTHER)), 't')
    expect(bank.files.size).toBe(2)
    const [a, b, c] = bank.questions.map((q) => getText(q, 'questiontext')!.files[0])
    expect(a.hash).toBe(b.hash)
    expect(a.hash).not.toBe(c.hash)
    expect([a.name, b.name]).toEqual(['a.png', 'b.png'])
    // Chaque question réécrit son propre fichier, avec les données.
    expect(write(bank).split(PNG)).toHaveLength(3)
  })

  it('ignore les retours à la ligne du base64', () => {
    const wrapped = PNG.slice(0, 20) + '\n   ' + PNG.slice(20, 50) + '\r\n' + PNG.slice(50)
    const bank = parseMoodleXml(quiz(withImage('a.png', wrapped), withImage('b.png', PNG)), 't')
    expect(bank.files.size).toBe(1)
    expect([...bank.files.values()][0]).toBe(PNG)
  })

  it('conserve chemin, sous-dossier et nom avec espaces à l’aller-retour', () => {
    const { b } = roundTrip(quiz(withImage('point rouge.png', PNG, '/sous dossier/')))
    const f = getText(b.questions[0], 'questiontext')!.files[0]
    expect(f).toMatchObject({ name: 'point rouge.png', path: '/sous dossier/', encoding: 'base64' })
    expect(getText(b.questions[0], 'questiontext')!.text).toContain('@@PLUGINFILE@@/sous dossier/point%20rouge.png')
  })

  it('conserve les fichiers des réponses, rétroactions, sous-questions et infos de catégorie', () => {
    const file = (n: string) => `<file name="${n}" path="/" encoding="base64">${OTHER}</file>`
    const { b } = roundTrip(
      quiz(
        categoryBlock('$course$/top/A', `<info format="html"><text>i</text>${file('cat.png')}</info>`),
        questionXml(
          'matching',
          'M',
          `<answer fraction="0"><text>r</text>${file('rep.png')}<feedback format="html"><text>f</text>${file('fb.png')}</feedback></answer>
           <subquestion format="html"><text>s</text>${file('sub.png')}<answer><text>x</text></answer></subquestion>`,
        ),
      ),
    )
    const q = b.questions[0]
    expect(q.answers[0].rt.files[0].name).toBe('rep.png')
    expect(q.answers[0].feedback!.files[0].name).toBe('fb.png')
    expect(q.subquestions[0].rt.files[0].name).toBe('sub.png')
    expect(b.categories[0].info!.files[0].name).toBe('cat.png')
    expect(b.files.size).toBe(1)
  })

  it('écrit ce que fournit la fonction de données (fichier absent : contenu vide)', () => {
    const bank = parseMoodleXml(quiz(withImage('a.png', PNG)), 't')
    const hash = [...bank.files.keys()][0]
    const seen: string[] = []
    const out = serializeBank(bank.questions, bank.categories, (h) => (seen.push(h), ''))
    expect(seen).toEqual([hash])
    expect(out).toContain('<file name="a.png" path="/" encoding="base64"></file>')
  })

  it('contentKey : stable, sensible au contenu et à la longueur', () => {
    expect(contentKey(PNG)).toBe(contentKey(PNG))
    expect(contentKey(PNG)).not.toBe(contentKey(PNG + 'A'))
    expect(contentKey('ab')).not.toBe(contentKey('ba'))
    expect(contentKey('')).toMatch(/-0$/)
    expect(contentKey('abc')).toMatch(/-3$/)
  })
})

describe('catégories', () => {
  it('rattache chaque question à la dernière catégorie lue ; avant toute catégorie, aucune', () => {
    const bank = parseMoodleXml(
      quiz(questionXml('description', 'Q0'), categoryBlock('$course$/top/A'), questionXml('description', 'Q1'), categoryBlock('  $course$/top/B  '), questionXml('description', 'Q2')),
      't',
    )
    expect(bank.questions.map((q) => q.category)).toEqual(['', '$course$/top/A', '$course$/top/B'])
    expect(bank.categories.map((c) => c.path)).toEqual(['$course$/top/A', '$course$/top/B'])
  })

  it('ne duplique pas une catégorie répétée et garde sa première description', () => {
    const info = (t: string) => `<info format="html"><text>${t}</text></info><idnumber>${t}</idnumber>`
    const bank = parseMoodleXml(quiz(categoryBlock('$course$/top/A', info('un')), questionXml('description', 'Q1'), categoryBlock('$course$/top/A', info('deux')), questionXml('description', 'Q2')), 't')
    expect(bank.categories).toEqual([{ path: '$course$/top/A', info: { format: 'html', text: 'un', files: [] }, idnumber: 'un' }])
    expect(bank.questions.every((q) => q.category === '$course$/top/A')).toBe(true)
  })

  it('conserve description, idnumber et chemin avec // et & à l’aller-retour', () => {
    const xml = quiz(
      categoryBlock('$course$/top/Force &amp; mouvement/Avant // après', '<info format="html"><text><![CDATA[<p>Desc</p>]]></text></info><idnumber>CAT-7</idnumber>'),
      questionXml('description', 'Q'),
    )
    const a = parseMoodleXml(xml, 't')
    const b = parseMoodleXml(write(a), 't')
    expect(b.categories).toEqual(a.categories)
    expect(a.categories[0]).toEqual({ path: '$course$/top/Force & mouvement/Avant // après', info: { format: 'html', text: '<p>Desc</p>', files: [] }, idnumber: 'CAT-7' })
  })

  it('une catégorie sans description en reçoit une vide, puis reste stable', () => {
    const a = parseMoodleXml(quiz(categoryBlock('$course$/top/A'), questionXml('description', 'Q')), 't')
    expect(a.categories[0]).toEqual({ path: '$course$/top/A', info: undefined, idnumber: undefined })
    const b = parseMoodleXml(write(a), 't')
    expect(b.categories[0]).toEqual({ path: '$course$/top/A', info: { format: 'html', text: '', files: [] }, idnumber: '' })
    expect(parseMoodleXml(write(b), 't').categories).toEqual(b.categories)
  })

  it('écrit une catégorie minimale pour une question dont la catégorie n’est pas listée', () => {
    const q = newQuestion('description', '$course$/top/Inconnue', 1)
    const back = parseMoodleXml(serializeBank([q], [], () => ''), 't')
    expect(back.questions[0].category).toBe('$course$/top/Inconnue')
    expect(back.categories.map((c) => c.path)).toEqual(['$course$/top/Inconnue'])
  })

  it('n’écrit pas de bloc de catégorie pour les questions sans catégorie, placées en tête', () => {
    const qs = [newQuestion('description', '$course$/top/A', 1), newQuestion('description', '', 2), newQuestion('description', '$course$/top/A', 3)]
    const out = serializeBank(qs, [], () => '')
    expect(out.match(/type="category"/g)).toHaveLength(1)
    expect(out.indexOf('type="description"')).toBeLessThan(out.indexOf('type="category"'))
    expect(parseMoodleXml(out, 't').questions.map((q) => q.category)).toEqual(['', '$course$/top/A', '$course$/top/A'])
  })
})

describe('étiquettes', () => {
  it('un bloc <tags/> vide est conservé', () => {
    const q = one(questionXml('description', 'Q', '<tags/>'))
    expect([q.hasTags, q.tags]).toEqual([true, []])
    expect(serializeQuestion(q, () => '')).toContain('<tags>')
    expect(parseMoodleXml(quiz(serializeQuestion(q, () => '')), 't').questions[0].hasTags).toBe(true)
  })

  it('sans bloc <tags>, rien n’est ajouté ; une étiquette ajoutée crée le bloc', () => {
    const q = one(questionXml('description', 'Q'))
    expect(q.hasTags).toBe(false)
    expect(serializeQuestion(q, () => '')).not.toContain('<tags>')
    expect(serializeQuestion({ ...q, tags: ['nouvelle'] }, () => '')).toContain('<tag><text>nouvelle</text></tag>')
  })
})

describe('signature (doublons exacts)', () => {
  const xml = quiz(categoryBlock('$course$/top/A'), questionXml('multichoice', 'Q', `<answer fraction="100"><text>a</text></answer>${tagsXml('t')}`))

  it('ignore identifiants, clés internes et métadonnées', () => {
    const [a] = parseMoodleXml(xml, 'a.xml').questions
    const [b] = parseMoodleXml(xml, 'b.xml').questions
    b.meta.status = 'validee'
    b.meta.note = 'x'
    expect(a.id).not.toBe(b.id)
    expect(signature(a)).toBe(signature(b))
  })

  it('change avec la catégorie, les étiquettes, le contenu ou une image', () => {
    const [a] = parseMoodleXml(xml, 'a.xml').questions
    expect(signature({ ...a, category: 'autre' })).not.toBe(signature(a))
    expect(signature({ ...a, tags: ['u'] })).not.toBe(signature(a))
    expect(signature({ ...a, answers: [{ ...a.answers[0], fraction: '50' }] })).not.toBe(signature(a))
    const withFile = { ...a, answers: [{ ...a.answers[0], rt: { ...a.answers[0].rt, files: [{ name: 'x.png', path: '/', encoding: 'base64', hash: 'h1' }] } }] }
    const otherFile = { ...a, answers: [{ ...a.answers[0], rt: { ...a.answers[0].rt, files: [{ name: 'x.png', path: '/', encoding: 'base64', hash: 'h2' }] } }] }
    expect(signature(withFile)).not.toBe(signature(otherFile))
  })
})

describe('éléments non interprétés', () => {
  it('une sous-question garde ses éléments inconnus', () => {
    const { b } = roundTrip(quiz(questionXml('matching', 'M', `<subquestion format="html"><text>s</text><answer><text>x</text></answer><extra id="1">ok</extra></subquestion>`)))
    expect(b.questions[0].subquestions[0].extra).toEqual(['<extra id="1">ok</extra>'])
  })

  it('un champ texte qui ne commence pas par <text> est conservé brut', () => {
    const q = one(questionXml('essay', 'E', `<graderinfo format="html"><file name="x.png" path="/" encoding="base64">${OTHER}</file><text>t</text></graderinfo>`))
    expect(getText(q, 'graderinfo')).toBeUndefined()
    expect(q.extra[0]).toContain('<graderinfo')
    expect(serializeQuestion(q, () => '')).toContain(OTHER)
  })

  it('un élément vide avec attribut n’est pas pris pour une propriété', () => {
    const q = one(questionXml('description', 'Q', '<option value="1"/>'))
    expect(getProp(q, 'option')).toBeUndefined()
    expect(q.extra).toEqual(['<option value="1"/>'])
  })
})
