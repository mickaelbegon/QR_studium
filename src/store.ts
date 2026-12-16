// État de la banque de questions, synchronisé avec le stockage local.
import { useCallback, useEffect, useRef, useState } from 'react'
import * as db from './db'
import { clearFiles, loadIntoMemory, registerFiles } from './files'
import { type Category, type Exam, type Question, getText, qName, setText, uid } from './model'
import { parseMoodleXml, signature } from './moodleXml'
import type { LevelEntry } from './levels'
import * as plan from './plan'
import type { UpdatePlan } from './plan'
import type { TagEntry } from './tagFile'
import type { Score } from './scores'
import { type Report, applyReport, originId, parseReport } from './report'

export type { UpdatePlan }

export function useBank() {
  const [questions, setQuestionsState] = useState<Question[]>([])
  const [categories, setCategoriesState] = useState<Category[]>([])
  const [exams, setExamsState] = useState<Exam[]>([])
  const [reports, setReportsState] = useState<Report[]>([])
  const [loaded, setLoaded] = useState(false)
  const ref = useRef({ questions, categories, exams, reports })
  ref.current = { questions, categories, exams, reports }
  // Les actions lisent l'état courant dans `ref`. Chaque écriture le met à jour tout de suite, sans attendre le
  // prochain rendu : deux actions enchaînées (import d'un XML puis de ses notes) ne repartent pas d'un état périmé.
  const setQuestions = (questions: Question[]) => {
    ref.current = { ...ref.current, questions }
    setQuestionsState(questions)
  }
  const setCategories = (categories: Category[]) => {
    ref.current = { ...ref.current, categories }
    setCategoriesState(categories)
  }
  const setExams = (exams: Exam[]) => {
    ref.current = { ...ref.current, exams }
    setExamsState(exams)
  }
  const setReports = (reports: Report[]) => {
    ref.current = { ...ref.current, reports }
    setReportsState(reports)
  }

  useEffect(() => {
    ;(async () => {
      const [qs, cs, fs, es, rs] = await Promise.all([db.loadQuestions(), db.loadCategories(), db.loadFiles(), db.loadExams(), db.loadReports()])
      setReports(rs)
      loadIntoMemory(fs.map((f) => [f.hash, f.data]))
      setQuestions(qs.sort((a, b) => a.meta.order - b.meta.order))
      setCategories(cs)
      setExams(es.sort((a, b) => a.created - b.created))
      setLoaded(true)
    })()
  }, [])

  const nextOrder = () => ref.current.questions.reduce((m, q) => Math.max(m, q.meta.order), 0) + 1

  const importXml = useCallback(async (files: File[]) => {
    const known = new Set(ref.current.questions.map(signature))
    const cats = [...ref.current.categories]
    const added: Question[] = []
    let skipped = 0
    let order = nextOrder()
    for (const file of files) {
      const parsed = parseMoodleXml(await file.text(), file.name)
      await registerFiles(parsed.files)
      for (const q of parsed.questions) {
        const sig = signature(q)
        if (known.has(sig)) {
          skipped++
          continue
        }
        known.add(sig)
        q.meta.order = order++
        added.push(q)
      }
      for (const c of parsed.categories) if (!cats.some((x) => x.path === c.path)) cats.push(c)
    }
    // Les rapports déjà importés s'appliquent aussi aux nouvelles questions.
    for (const r of ref.current.reports) for (const q of applyReport(added, r.data)) added[added.findIndex((x) => x.id === q.id)] = q
    await db.putQuestions(added)
    await db.putCategories(cats)
    setQuestions([...ref.current.questions, ...added])
    setCategories(cats)
    return { added: added.length, skipped }
  }, [])

  /**
   * Compare un fichier XML corrigé à la banque : les questions reconnues dont le contenu diffère
   * seront remplacées. Rien n'est écrit tant que `applyUpdate` n'est pas appelé.
   */
  const planUpdate = useCallback(async (file: File): Promise<UpdatePlan> => {
    const parsed = parseMoodleXml(await file.text(), file.name)
    return plan.planContent(ref.current.questions, parsed.questions, parsed.files)
  }, [])

  /** Applique un plan de mise à jour ; chaque version remplacée va dans l'historique. */
  const applyUpdate = useCallback(async (plan: UpdatePlan, note: string) => {
    await registerFiles(plan.files)
    const now = Date.now()
    const next = new Map(plan.updates.map((q) => [q.id, { ...q, meta: { ...q.meta, modified: now } }]))
    for (const prev of ref.current.questions) if (next.has(prev.id)) await db.addVersion({ qid: prev.id, date: prev.meta.modified, note, snapshot: prev })
    await db.putQuestions([...next.values()])
    setQuestions(ref.current.questions.map((q) => next.get(q.id) ?? q))
    return next.size
  }, [])

  /**
   * Renomme des catégories : `fn` donne le nouveau chemin de chaque chemin existant.
   * Deux catégories qui aboutissent au même chemin fusionnent. Pas d'entrée d'historique : le contenu des questions ne change pas.
   */
  const renameCategories = useCallback(async (fn: (path: string) => string) => {
    const changed = ref.current.questions.filter((q) => fn(q.category) !== q.category).map((q) => ({ ...q, category: fn(q.category) }))
    const byId = new Map(changed.map((q) => [q.id, q]))
    const cats = new Map<string, Category>()
    for (const c of ref.current.categories) {
      const path = fn(c.path)
      if (!cats.has(path)) cats.set(path, { ...c, path })
    }
    const renamed = [...cats.keys()].filter((p) => !ref.current.categories.some((c) => c.path === p)).length
    await db.putQuestions(changed)
    await db.replaceCategories([...cats.values()])
    setQuestions(ref.current.questions.map((q) => byId.get(q.id) ?? q))
    setCategories([...cats.values()])
    return { questions: changed.length, categories: renamed }
  }, [])

  /** Questions dont le titre change, d'après une table identifiant d'origine → nouveau titre. Rien n'est écrit. */
  const planTitles = useCallback((titles: Map<number, string>): UpdatePlan => plan.planTitles(ref.current.questions, titles), [])

  /** Questions dont l'étiquette de niveau change, d'après un fichier de niveaux. Rien n'est écrit. */
  const planLevels = useCallback((entries: LevelEntry[]): UpdatePlan => plan.planLevels(ref.current.questions, entries), [])

  /** Questions dont une étiquette change, d'après un fichier d'étiquettes. Rien n'est écrit. */
  const planTags = useCallback((entries: TagEntry[]): UpdatePlan => plan.planTags(ref.current.questions, entries), [])

  /** Change la catégorie de plusieurs questions (identifiant → chemin). Pas d'entrée d'historique : le contenu ne change pas. */
  const moveQuestions = useCallback(async (to: Map<string, string>) => {
    const changed = ref.current.questions.filter((q) => to.has(q.id) && to.get(q.id) !== q.category).map((q) => ({ ...q, category: to.get(q.id)! }))
    const byId = new Map(changed.map((q) => [q.id, q]))
    const cats = [...ref.current.categories]
    for (const q of changed) if (q.category && !cats.some((c) => c.path === q.category)) cats.push({ path: q.category })
    await db.putQuestions(changed)
    if (cats.length !== ref.current.categories.length) {
      await db.putCategories(cats)
      setCategories(cats)
    }
    setQuestions(ref.current.questions.map((q) => byId.get(q.id) ?? q))
    return changed.length
  }, [])

  /** Supprime des catégories (vides) de la liste. */
  const removeCategories = useCallback(async (paths: string[]) => {
    const gone = new Set(paths)
    const cats = ref.current.categories.filter((c) => !gone.has(c.path))
    await db.replaceCategories(cats)
    setCategories(cats)
  }, [])

  /** Applique des scores de difficulté et de temps (par identifiant d'origine, sinon par titre). */
  const importScores = useCallback(async (scores: Score[]) => {
    const changed = plan.scoreChanges(ref.current.questions, scores)
    const byId = new Map(changed.map((q) => [q.id, q]))
    await db.putQuestions(changed)
    setQuestions(ref.current.questions.map((q) => byId.get(q.id) ?? q))
    return { matched: changed.length, total: scores.length }
  }, [])

  /** Rattache des propositions de distracteurs aux questions, par identifiant d'origine. */
  const importProposals = useCallback(async (proposals: Map<number, Question['meta']['proposal']>) => {
    const changed: Question[] = []
    for (const q of ref.current.questions) {
      const o = originId(q)
      const proposal = o === null ? undefined : proposals.get(o)
      if (proposal) changed.push({ ...q, meta: { ...q.meta, proposal } })
    }
    const byId = new Map(changed.map((q) => [q.id, q]))
    await db.putQuestions(changed)
    setQuestions(ref.current.questions.map((q) => byId.get(q.id) ?? q))
    return { matched: changed.length, total: proposals.size }
  }, [])

  /** Importe un rapport JSON et rattache ses notes aux questions (par l'étiquette id-origine-<ID>). */
  const importReport = useCallback(async (file: File) => {
    const report = parseReport(await file.text(), file.name)
    // Un fichier de notes sans analyse (sauvegarde d'une banque sans rapport) ne crée pas d'onglet « Rapport ».
    const d = report.data
    if (d.questions.length || d.defauts_recurrents?.length || d.lacunes?.length || d.questions_suggerees?.length) {
      await db.putReport(report)
      setReports([...ref.current.reports.filter((r) => r.name !== report.name), report])
    }
    const changed = applyReport(ref.current.questions, report.data)
    const byId = new Map(changed.map((q) => [q.id, q]))
    await db.putQuestions(changed)
    setQuestions(ref.current.questions.map((q) => byId.get(q.id) ?? q))
    return { matched: changed.length, total: report.data.questions.length }
  }, [])

  /** Enregistre une question ; l'état précédent est archivé dans l'historique. */
  const saveQuestion = useCallback(async (q: Question, note = '') => {
    const prev = ref.current.questions.find((x) => x.id === q.id)
    const next = { ...q, meta: { ...q.meta, modified: Date.now() } }
    if (prev) await db.addVersion({ qid: q.id, date: prev.meta.modified, note, snapshot: prev })
    await db.putQuestions([next])
    setQuestions(prev ? ref.current.questions.map((x) => (x.id === q.id ? next : x)) : [...ref.current.questions, next])
    if (next.category && !ref.current.categories.some((c) => c.path === next.category)) {
      const cats = [...ref.current.categories, { path: next.category }]
      await db.putCategories(cats)
      setCategories(cats)
    }
    return next
  }, [])

  /** Remplace les métadonnées d'une question (sans entrée d'historique). */
  const saveMeta = useCallback(async (id: string, meta: Question['meta']) => {
    const prev = ref.current.questions.find((x) => x.id === id)
    if (!prev) return
    const next = { ...prev, meta }
    await db.putQuestions([next])
    setQuestions(ref.current.questions.map((x) => (x.id === id ? next : x)))
  }, [])

  /** Statut et note privée : pas d'entrée d'historique, rien n'est exporté. */
  const updateMeta = useCallback(async (id: string, meta: Partial<Question['meta']>) => {
    const prev = ref.current.questions.find((x) => x.id === id)
    if (!prev) return
    const next = { ...prev, meta: { ...prev.meta, ...meta } }
    await db.putQuestions([next])
    setQuestions(ref.current.questions.map((x) => (x.id === id ? next : x)))
  }, [])

  const duplicate = useCallback(async (id: string) => {
    const src = ref.current.questions.find((x) => x.id === id)
    if (!src) return null
    const copy: Question = structuredClone(src)
    copy.id = uid()
    copy.answers.forEach((a) => (a.k = uid()))
    copy.subquestions.forEach((s) => (s.k = uid()))
    const name = getText(copy, 'name') ?? { text: '', files: [] }
    setText(copy, 'name', { ...name, text: qName(src) + ' (variante)' })
    const idn = copy.fields.find((f) => f.kind === 'prop' && f.tag === 'idnumber')
    if (idn && idn.kind === 'prop') idn.value = ''
    const now = Date.now()
    copy.meta = { ...copy.meta, status: 'brouillon', order: nextOrder(), created: now, modified: now }
    await db.putQuestions([copy])
    setQuestions([...ref.current.questions, copy])
    return copy
  }, [])

  const removeQuestion = useCallback(async (id: string) => {
    await db.deleteQuestions([id])
    setQuestions(ref.current.questions.filter((x) => x.id !== id))
    for (const e of ref.current.exams) if (e.items.includes(id)) await db.putExam({ ...e, items: e.items.filter((i) => i !== id) })
    setExams(ref.current.exams.map((e) => ({ ...e, items: e.items.filter((i) => i !== id) })))
  }, [])

  const removeQuestions = useCallback(async (ids: string[]) => {
    const gone = new Set(ids)
    await db.deleteQuestions(ids)
    setQuestions(ref.current.questions.filter((x) => !gone.has(x.id)))
    const exams = ref.current.exams.map((e) => (e.items.some((i) => gone.has(i)) ? { ...e, items: e.items.filter((i) => !gone.has(i)) } : e))
    for (const e of exams) if (e !== ref.current.exams.find((x) => x.id === e.id)) await db.putExam(e)
    setExams(exams)
  }, [])

  /** Annule une suppression : remet les questions et les examens tels qu'ils étaient. */
  const restore = useCallback(async (qs: Question[], exams: Exam[]) => {
    await db.putQuestions(qs)
    for (const e of exams) await db.putExam(e)
    const present = new Set(ref.current.questions.map((q) => q.id))
    setQuestions([...ref.current.questions, ...qs.filter((q) => !present.has(q.id))].sort((a, b) => a.meta.order - b.meta.order))
    setExams(exams)
  }, [])

  /** Recrée les examens décrits dans un fichier de notes de sauvegarde. */
  const restoreExams = useCallback(async (list: { nom: string; questions: { nom: string; id_origine: number | null }[] }[]) => {
    const bank = ref.current.questions
    const exams: Exam[] = list.map((e, i) => ({ id: uid(), name: e.nom, created: Date.now() + i, items: plan.examItems(bank, e.questions) }))
    for (const e of exams) await db.putExam(e)
    setExams([...ref.current.exams, ...exams])
    return exams.length
  }, [])

  const saveExam = useCallback(async (e: Exam) => {
    await db.putExam(e)
    const list = ref.current.exams
    setExams(list.some((x) => x.id === e.id) ? list.map((x) => (x.id === e.id ? e : x)) : [...list, e])
  }, [])

  const removeExam = useCallback(async (id: string) => {
    await db.deleteExam(id)
    setExams(ref.current.exams.filter((x) => x.id !== id))
  }, [])

  const clear = useCallback(async () => {
    await db.clearAll()
    clearFiles()
    setQuestions([])
    setCategories([])
    setExams([])
    setReports([])
  }, [])

  return { questions, categories, exams, reports, loaded, nextOrder, importXml, importReport, importScores, planTitles, planLevels, planTags, renameCategories, removeCategories, moveQuestions, importProposals, planUpdate, applyUpdate, saveQuestion, updateMeta, saveMeta, duplicate, removeQuestion, removeQuestions, restore, restoreExams, saveExam, removeExam, clear }
}

export type Bank = ReturnType<typeof useBank>
