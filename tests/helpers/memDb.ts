// Remplaçant en mémoire de src/db.ts (IndexedDB), pour monter l'application entière dans jsdom :
//   vi.mock('../src/db', async () => (await import('./helpers/memDb')).dbMock)
import type { Category, Exam, Question, Version } from '../../src/model'
import { parseMoodleXml } from '../../src/moodleXml'
import type { Report } from '../../src/report'

export const mem = {
  questions: new Map<string, Question>(),
  categories: new Map<string, Category>(),
  files: new Map<string, { hash: string; data: string }>(),
  exams: new Map<string, Exam>(),
  reports: new Map<string, Report>(),
  versions: [] as Version[],
}

export function resetMem(): void {
  for (const m of [mem.questions, mem.categories, mem.files, mem.exams, mem.reports]) m.clear()
  mem.versions.length = 0
}

const clone = <T,>(x: T): T => structuredClone(x)
const put =
  <T,>(m: Map<string, T>, key: keyof T) =>
  async (items: T[]) => {
    for (const i of items) m.set(i[key] as string, clone(i))
  }

export const dbMock = {
  loadQuestions: async () => [...mem.questions.values()].map(clone),
  loadCategories: async () => [...mem.categories.values()].map(clone),
  loadFiles: async () => [...mem.files.values()].map(clone),
  loadExams: async () => [...mem.exams.values()].map(clone),
  loadReports: async () => [...mem.reports.values()].map(clone),
  putReport: async (r: Report) => void mem.reports.set(r.name, clone(r)),
  deleteReport: async (n: string) => void mem.reports.delete(n),
  putQuestions: put(mem.questions, 'id'),
  deleteQuestions: async (ids: string[]) => ids.forEach((id) => mem.questions.delete(id)),
  putCategories: put(mem.categories, 'path'),
  replaceCategories: async (cs: Category[]) => {
    mem.categories.clear()
    for (const c of cs) mem.categories.set(c.path, clone(c))
  },
  putFiles: put(mem.files, 'hash'),
  putExam: async (e: Exam) => void mem.exams.set(e.id, clone(e)),
  deleteExam: async (id: string) => void mem.exams.delete(id),
  addVersion: async (v: Version) => void mem.versions.push(clone({ ...v, vid: mem.versions.length + 1 })),
  getVersions: async (qid: string) => mem.versions.filter((v) => v.qid === qid),
  clearAll: async () => resetMem(),
}

/** Écrit dans la base les questions et catégories d'un XML, dans l'ordre du fichier ; `fill` peut les retoucher avant. */
export function seed(xml: string, fill: (qs: Question[]) => void = () => {}): Question[] {
  const parsed = parseMoodleXml(xml, 'seed.xml')
  parsed.questions.forEach((q, i) => {
    q.meta.order = i + 1
    // Dates fixes : l'affichage ne dépend pas de l'heure du test.
    q.meta.created = q.meta.modified = 1_700_000_000_000
  })
  fill(parsed.questions)
  for (const q of parsed.questions) mem.questions.set(q.id, q)
  for (const c of parsed.categories) mem.categories.set(c.path, c)
  for (const [hash, data] of parsed.files) mem.files.set(hash, { hash, data })
  return parsed.questions
}
