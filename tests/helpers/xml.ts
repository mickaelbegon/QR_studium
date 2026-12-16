// Fabriques partagées par les tests du format Moodle XML et de la banque.
import { expect } from 'vitest'
import { comparable } from '../../src/model'
import { type ParsedBank, parseMoodleXml, serializeBank } from '../../src/moodleXml'

/** Entoure des questions d'un document <quiz> complet. */
export const quiz = (...questions: string[]): string => `<?xml version="1.0" encoding="UTF-8"?>\n<quiz>\n${questions.join('\n')}\n</quiz>\n`

/** Bloc de catégorie Moodle (le chemin est écrit tel quel : l'appelant échappe ce qu'il faut). */
export const categoryBlock = (path: string, extra = ''): string => `<question type="category"><category><text>${path}</text></category>${extra}</question>`

/** Question minimale : nom, énoncé (en CDATA) et contenu libre. */
export function questionXml(type: string, name: string, inner = '', text = '<p>Énoncé</p>'): string {
  return `<question type="${type}">
    <name><text>${name}</text></name>
    <questiontext format="html"><text><![CDATA[${text}]]></text></questiontext>
    ${inner}
  </question>`
}

export const tagsXml = (...tags: string[]): string => `<tags>${tags.map((t) => `<tag><text>${t}</text></tag>`).join('')}</tags>`

/** Sérialise une banque lue, avec les données de fichiers qu'elle contient. */
export const write = (bank: ParsedBank): string => serializeBank(bank.questions, bank.categories, (h) => bank.files.get(h) ?? '')

/**
 * Lit, réécrit, relit : le contenu doit être identique, et une seconde écriture doit redonner
 * exactement le même texte (l'export est stable).
 */
export function roundTrip(xml: string, source = 'test.xml') {
  const a = parseMoodleXml(xml, source)
  const out = write(a)
  const b = parseMoodleXml(out, source)
  expect(b.questions.map(comparable)).toEqual(a.questions.map(comparable))
  expect([...b.files.entries()].sort()).toEqual([...a.files.entries()].sort())
  expect(write(b)).toBe(out)
  return { a, b, out }
}

/** Petit PNG 1×1 en base64 (données synthétiques). */
export const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
export const OTHER = 'QUJDREVGR0g='
