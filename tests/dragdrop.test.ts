import { describe, expect, it } from 'vitest'
import { dragBoxXml, dragBoxes, dropZones, parseDragBox } from '../src/dragbox'
import {
  type DdDrag,
  type DdDrop,
  type DdModel,
  dataUrl,
  dragXml,
  dropGroup,
  dropXml,
  gradeDd,
  isDdExtra,
  readDd,
  removeDrag,
  setBackground,
  writeDd,
} from '../src/ddimage'
import { newQuestion } from '../src/model'

describe('dragbox (glisser-déposer sur texte)', () => {
  const xml = '<dragbox>\n      <text>mitochondrie</text>\n      <group>2</group>\n      <infinite/>\n    </dragbox>'

  it('parseDragBox lit texte, groupe, réutilisable', () => {
    expect(parseDragBox(xml)).toEqual({ text: 'mitochondrie', group: '2', infinite: true })
  })

  it('groupe absent : 1 ; pas infini par défaut', () => {
    expect(parseDragBox('<dragbox><text>a</text></dragbox>')).toEqual({ text: 'a', group: '1', infinite: false })
  })

  it('un autre élément ou un XML invalide : null', () => {
    expect(parseDragBox('<drag><text>a</text></drag>')).toBeNull()
    expect(parseDragBox('<dragbox><text>a</dragbox')).toBeNull()
  })

  it('dragBoxXml réécrit à l’identique un choix parsé', () => {
    expect(dragBoxXml(parseDragBox(xml)!)).toBe(xml)
  })

  it('aller-retour avec caractères spéciaux et sans <infinite/>', () => {
    const box = { text: 'a < b & c > d', group: '3', infinite: false }
    const out = dragBoxXml(box)
    expect(out).not.toContain('<infinite')
    expect(out).toContain('a &lt; b &amp; c &gt; d')
    expect(parseDragBox(out)).toEqual(box)
  })

  it('dragBoxes : ne garde que les <dragbox>, avec leur position dans extra', () => {
    const q = newQuestion('ddwtos', 'c', 0)
    q.extra = ['<shuffleanswers>1</shuffleanswers>', dragBoxXml({ text: 'A', group: '1', infinite: false }), '<dragboxed/>', dragBoxXml({ text: 'B', group: '2', infinite: true })]
    const res = dragBoxes(q)
    expect(res.map((r) => [r.i, r.box.text])).toEqual([[1, 'A'], [3, 'B']])
  })

  it('dropZones : numéros des [[n]] dans l’ordre, doublons conservés', () => {
    expect(dropZones('Le [[1]] est dans la [[2]] et le [[1]]. [[x]] [ [3] ]')).toEqual([1, 2, 1])
    expect(dropZones('<p>Rien</p>')).toEqual([])
    expect(dropZones('[[12]]')).toEqual([12])
  })
})

const drag = (no: number, text: string, extra: Partial<DdDrag> = {}): DdDrag => ({ no, text, group: '1', infinite: false, file: '', ...extra })
const drop = (no: number, choice: number, x = 10, y = 20): DdDrop => ({ no, label: '', choice, x, y })
const model = (drags: DdDrag[], drops: DdDrop[]): DdModel => ({ bgName: '', bgData: '', drags, drops })

describe('ddimage : lecture et écriture', () => {
  it('isDdExtra reconnaît file, drag, drop uniquement', () => {
    expect(isDdExtra('<drag>x</drag>')).toBe(true)
    expect(isDdExtra('<drop>x</drop>')).toBe(true)
    expect(isDdExtra('<file name="a.png">x</file>')).toBe(true)
    expect(isDdExtra('<dragbox/>')).toBe(false)
    expect(isDdExtra('<shuffleanswers>1</shuffleanswers>')).toBe(false)
  })

  it('writeDd puis readDd : étiquettes et zones numérotées dans l’ordre, fond intact', () => {
    const q = newQuestion('ddimageortext', 'c', 0)
    setBackground(q, 'fond.png', 'AAAA')
    q.extra.push('<shuffleanswers>1</shuffleanswers>')
    writeDd(q, [drag(9, 'cœur', { group: '2', infinite: true }), drag(9, 'foie')], [drop(7, 2, 12.4, 30.6), drop(7, 1)])
    const m = readDd(q)
    expect(m.bgName).toBe('fond.png')
    expect(m.bgData).toBe('AAAA')
    expect(m.drags.map((d) => [d.no, d.text, d.group, d.infinite])).toEqual([[1, 'cœur', '2', true], [2, 'foie', '1', false]])
    expect(m.drops.map((d) => [d.no, d.choice, d.x, d.y])).toEqual([[1, 2, 12, 31], [2, 1, 10, 20]])
    expect(q.extra[0].startsWith('<file')).toBe(true)
    expect(q.extra).toContain('<shuffleanswers>1</shuffleanswers>')
  })

  it('writeDd remplace les anciennes étiquettes sans dupliquer ni toucher au reste', () => {
    const q = newQuestion('ddimageortext', 'c', 0)
    q.extra = ['<file name="f.png" encoding="base64">QQ==</file>', dragXml(drag(1, 'a')), dropXml(drop(1, 1)), '<other/>']
    writeDd(q, [drag(1, 'b')], [])
    const m = readDd(q)
    expect(m.drags.map((d) => d.text)).toEqual(['b'])
    expect(m.drops).toEqual([])
    expect(q.extra.filter((x) => x === '<other/>')).toHaveLength(1)
    expect(q.extra.filter((x) => x.startsWith('<file'))).toHaveLength(1)
    // les étiquettes restent à la place de l'ancien bloc : après le fond, avant <other/>
    expect(q.extra.indexOf('<other/>')).toBe(q.extra.length - 1)
  })

  it('étiquette-image : son <file> est conservé tel quel à l’aller-retour', () => {
    const file = '<file name="coeur.png" path="/" encoding="base64">QUJD</file>'
    const q = newQuestion('ddimageortext', 'c', 0)
    q.extra = [dragXml(drag(1, '', { file }))]
    const d = readDd(q).drags[0]
    expect(d.file).toBe(file)
    expect(d.text).toBe('')
    const q2 = newQuestion('ddimageortext', 'c', 0)
    writeDd(q2, [d], [])
    expect(readDd(q2).drags[0].file).toBe(file)
  })

  it('texte avec caractères spéciaux : échappé puis relu', () => {
    const q = newQuestion('ddimageortext', 'c', 0)
    writeDd(q, [drag(1, 'a<b & c')], [{ ...drop(1, 1), label: 'zone <1>' }])
    const m = readDd(q)
    expect(m.drags[0].text).toBe('a<b & c')
    expect(m.drops[0].label).toBe('zone <1>')
  })

  it('readDd ne retient que la première image de fond', () => {
    const q = newQuestion('ddimageortext', 'c', 0)
    q.extra = ['<file name="a.png" encoding="base64">AA</file>', '<file name="b.png" encoding="base64">BB</file>']
    expect(readDd(q)).toMatchObject({ bgName: 'a.png', bgData: 'AA' })
  })

  it('setBackground : remplace le fond existant, sinon l’insère en tête, nom assaini', () => {
    const q = newQuestion('ddimageortext', 'c', 0)
    q.extra = ['<drag/>']
    setBackground(q, 'a"<b>.png', 'XX')
    expect(q.extra[0]).toBe('<file name="a__b_.png" encoding="base64">XX</file>')
    setBackground(q, 'c.png', 'YY')
    expect(q.extra).toHaveLength(2)
    expect(readDd(q).bgName).toBe('c.png')
  })

  it('dataUrl : type MIME selon l’extension, espaces du base64 retirés, vide si pas de données', () => {
    expect(dataUrl('a.JPG', 'AA\nBB ')).toBe('data:image/jpeg;base64,AABB')
    expect(dataUrl('a.svg', 'x')).toBe('data:image/svg+xml;base64,x')
    expect(dataUrl('sans-extension', 'x')).toBe('data:image/png;base64,x')
    expect(dataUrl('a.png', '')).toBe('')
  })
})

describe('ddimage : suppression, groupes, notation', () => {
  it('removeDrag : renumérote les étiquettes suivantes et les zones qui les attendent', () => {
    const m = model([drag(1, 'a'), drag(2, 'b'), drag(3, 'c')], [drop(1, 1), drop(2, 3), drop(3, 2)])
    const r = removeDrag(m, 2)
    expect(r.drags.map((d) => [d.no, d.text])).toEqual([[1, 'a'], [2, 'c']])
    expect(r.drops.map((d) => d.choice)).toEqual([1, 2, 2]) // 1 inchangé, 3 -> 2, la zone de l'étiquette supprimée garde 2
  })

  it('removeDrag : n’altère pas le modèle d’origine', () => {
    const m = model([drag(1, 'a'), drag(2, 'b')], [drop(1, 2)])
    removeDrag(m, 1)
    expect(m.drags.map((d) => d.no)).toEqual([1, 2])
    expect(m.drops[0].choice).toBe(2)
  })

  it('dropGroup : groupe de l’étiquette attendue, 1 si inconnue', () => {
    const m = model([drag(1, 'a', { group: '3' })], [drop(1, 1), drop(2, 9)])
    expect(dropGroup(m, m.drops[0])).toBe('3')
    expect(dropGroup(m, m.drops[1])).toBe('1')
  })

  it('gradeDd : part des zones correctes', () => {
    const m = model([drag(1, 'a'), drag(2, 'b'), drag(3, 'c')], [drop(1, 1), drop(2, 2), drop(3, 3)])
    expect(gradeDd(m, { 1: 1, 2: 2, 3: 3 })).toBe(1)
    expect(gradeDd(m, { 1: 1, 2: 3 })).toBeCloseTo(1 / 3)
    expect(gradeDd(m, {})).toBe(0)
  })

  it('gradeDd : modèle sans zone : 0', () => {
    expect(gradeDd(model([drag(1, 'a')], []), {})).toBe(0)
  })

  it('gradeDd : étiquettes équivalentes (même texte, même groupe) interchangeables', () => {
    const m = model([drag(1, 'oui'), drag(2, ' oui '), drag(3, 'non')], [drop(1, 1), drop(2, 2)])
    expect(gradeDd(m, { 1: 2, 2: 1 })).toBe(1)
    expect(gradeDd(m, { 1: 3, 2: 1 })).toBe(0.5)
  })

  it('gradeDd : même texte mais groupes différents, ou étiquettes-images : non équivalentes', () => {
    const m = model([drag(1, 'oui'), drag(2, 'oui', { group: '2' })], [drop(1, 1)])
    expect(gradeDd(m, { 1: 2 })).toBe(0)
    const file = '<file name="a.png">QQ==</file>'
    const mi = model([drag(1, '', { file }), drag(2, '', { file })], [drop(1, 1)])
    expect(gradeDd(mi, { 1: 2 })).toBe(0)
    expect(gradeDd(mi, { 1: 1 })).toBe(1)
  })
})
