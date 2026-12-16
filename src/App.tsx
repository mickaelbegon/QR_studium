import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FRESH_KEY, useAutoBackup, useBankKeys, useColumns, useFilters, useStartupLoad, useToast } from './appHooks'
import { CategoryPanel, FilterPanel, QuestionRow } from './BankList'
import { categoryTree, commonCategoryDepth, examCountsByCategory, filterQuestions } from './bankView'
import { useCategoryTools } from './categoryTools'
import { download, fileSafe, stamp } from './download'
import { ExportMenu } from './ExportMenu'
import { type DetailTab, QuestionDetail } from './QuestionDetail'
import { QuestionEditor } from './Editor'
import { ExamsView, PrintSheet } from './Exams'
import { fileData } from './files'
import { importJson } from './importFiles'
import { type Issue, findDuplicates, lintQuestion } from './lint'
import { CREATABLE, type Exam, type Question, SEP, emptyRt, setProp, setText, uid, categoryLabel, categoryParts, mapCategory, fold, getText, newQuestion, plain, qName, searchText, typeLabel } from './model'
import { serializeBank } from './moodleXml'
import { type Report, type Suggestion, exportReport } from './report'
import { ReportView } from './ReviewPanel'
import { points, stats, statsLabel } from './scores'
import { useBank } from './store'
import { tidyQuestion } from './tidy'
import { useStudentWindow } from './StudentWindow'
import { ClaudePanel } from './Claude'

const NEW_CATEGORY = '\u0000nouvelle'
export default function App() {
  const bank = useBank()
  const { questions, categories, exams, reports } = bank
  const [view, setView] = useState<'bank' | 'exams' | 'report'>('bank')
  const [sel, setSel] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const dirty = useRef(false)
  const [tab, setTab] = useState<DetailTab>('preview')
  const { filters, set: setFilter, clear: clearFilters } = useFilters()
  // Catégorie sélectionnée dans l'arbre (clé de nœud) ; `null` : toutes les questions.
  const cat = filters.category
  const setCat = (key: string | null) => setFilter('category', key)
  const [examId, setExamIdRaw] = useState<string | null>(() => {
    try {
      return localStorage.getItem('qr.exam')
    } catch {
      return null
    }
  })
  const [print, setPrint] = useState<{ exam: Exam; corrige: boolean } | null>(null)
  const { toast, canUndo, say, runUndo } = useToast()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const lastPick = useRef<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [claude, setClaude] = useState(false)
  const grip = useColumns(claude)
  const fileInput = useRef<HTMLInputElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)

  const setExamId = (id: string | null) => {
    setExamIdRaw(id)
    try {
      id ? localStorage.setItem('qr.exam', id) : localStorage.removeItem('qr.exam')
    } catch {
      /* préférence non mémorisée */
    }
  }

  // ---- Index de recherche, alertes, arborescence ----
  const index = useMemo(() => new Map(questions.map((q) => [q.id, searchText(q)])), [questions])
  const issues = useMemo(() => {
    const dup = findDuplicates(questions)
    return new Map<string, Issue[]>(questions.map((q) => [q.id, lintQuestion(q, dup)]))
  }, [questions])

  const tree = useMemo(() => categoryTree(questions, categories), [questions, categories])

  const exam = exams.find((e) => e.id === examId) ?? null
  // Fenêtre « vue étudiant » : la question sélectionnée, ou l'examen en cours.
  const examContent = useMemo(() => {
    if (!exam) return null
    const byId = new Map(questions.map((q) => [q.id, q]))
    return { name: exam.name, questions: exam.items.map((id) => byId.get(id)).filter((q): q is Question => !!q) }
  }, [exam, questions])
  const studentWindow = useStudentWindow(questions.find((q) => q.id === sel) ?? null, examContent)
  // Nombre de questions de chaque catégorie déjà retenues dans l'examen en cours.
  const examCounts = useMemo(() => examCountsByCategory(questions, exam), [questions, exam])
  const examTotal = exam ? questions.filter((q) => exam.items.includes(q.id)).length : 0

  // Dans les menus, on n'affiche pas les niveaux communs à toutes les catégories (« KIN2024 – Banque… »).
  const commonDepth = useMemo(() => commonCategoryDepth(questions, categories), [questions, categories])
  const shortLabel = (path: string) => (path ? categoryParts(path).slice(commonDepth).join(' › ') : categoryLabel(path))

  const filtered = useMemo(() => filterQuestions(questions, filters, index, issues), [questions, filters, index, issues])

  const current = questions.find((q) => q.id === sel) ?? null
  const types = useMemo(() => [...new Set(questions.map((q) => q.type))], [questions])

  // ---- Actions ----
  const leaveEdit = () => {
    if (editing && dirty.current && !confirm('Abandonner les modifications non enregistrées ?')) return false
    setEditing(false)
    dirty.current = false
    return true
  }
  const select = (id: string) => {
    if (id === sel || !leaveEdit()) return
    setSel(id)
    if (tab === 'history') setTab('preview')
  }

  const categoryTools = useCategoryTools(bank, { tree, cat, setCat, leaveEdit, say })

  const importFiles = async (files: File[]) => {
    const xml = files.filter((f) => f.name.toLowerCase().endsWith('.xml'))
    const json = files.filter((f) => f.name.toLowerCase().endsWith('.json'))
    if (!xml.length && !json.length) return say('Aucun fichier .xml ou .json à importer.')
    setBusy(true)
    try {
      const msgs: string[] = []
      if (xml.length) {
        const r = await bank.importXml(xml)
        msgs.push(`${r.added} question${r.added > 1 ? 's' : ''} importée${r.added > 1 ? 's' : ''}` + (r.skipped ? `, ${r.skipped} déjà présente${r.skipped > 1 ? 's' : ''} ignorée${r.skipped > 1 ? 's' : ''}` : ''))
      }
      // Le rapport passe après le XML pour retrouver ses questions.
      for (const f of json) msgs.push(await importJson(bank, f))
      say(msgs.join(' · ') + '.')
    } catch (e) {
      alert('Import impossible : ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  /** Remplace la banque du navigateur par la sauvegarde la plus récente de data_prive/sauvegardes. */
  const restoreBackup = async () => {
    if (!leaveEdit()) return
    let saves: { name: string; mtime: number }[] = []
    try {
      saves = await (await fetch('/api/data-prive?dossier=sauvegardes')).json()
    } catch {
      /* serveur local arrêté */
    }
    const latest = saves.filter((f) => f.name.startsWith('banque-')).sort((x, y) => x.name.localeCompare(y.name)).pop()
    if (!latest) return alert('Aucune sauvegarde trouvée dans data_prive/sauvegardes (ou l’application n’a pas été lancée avec lancer.bat).')
    const when = new Date(latest.mtime).toLocaleString('fr-CA', { dateStyle: 'long', timeStyle: 'short' })
    if (!confirm(`Remplacer la banque de ce navigateur (${questions.length} question${questions.length > 1 ? 's' : ''}) par la sauvegarde « ${latest.name} », écrite le ${when} ?\n\nQuestions, étiquettes, notes de révision, difficulté, temps et examens viennent de la sauvegarde. L’historique des versions et les propositions de distracteurs de ce navigateur sont perdus.`)) return
    await bank.clear()
    try {
      localStorage.removeItem(FRESH_KEY)
    } catch {
      /* sans effet si le stockage est indisponible */
    }
    // Au rechargement, la banque est vide : la sauvegarde la plus récente est restaurée d'elle-même.
    location.reload()
  }

  /** Retire les paragraphes vides et les sauts de ligne en trop dans toutes les questions. */
  const tidyAll = async () => {
    if (!leaveEdit()) return
    const updates = questions.map(tidyQuestion).filter((q): q is Question => !!q)
    const n = updates.length
    if (!n) return say('Rien à nettoyer : aucune question n’a de paragraphe vide ni de saut de ligne en trop.')
    const names = updates.slice(0, 8).map((q) => '• ' + (qName(q) || '(sans nom)')).join('\n')
    if (!confirm(`${n} question${n > 1 ? 's ont' : ' a'} des paragraphes vides ou des sauts de ligne en trop (énoncé, réponses ou rétroactions).\n\n${names}${n > 8 ? `\n… et ${n - 8} autre${n - 8 > 1 ? 's' : ''}` : ''}\n\nLe texte et les images ne changent pas ; la version actuelle de chaque question reste dans son historique. Nettoyer ?`)) return
    setBusy(true)
    try {
      await bank.applyUpdate({ updates, same: 0, unknown: 0, files: new Map() }, 'Mise en forme nettoyée')
      say(`Mise en forme nettoyée dans ${n} question${n > 1 ? 's' : ''}.`)
    } finally {
      setBusy(false)
    }
  }

  /** Remplace le contenu des questions de la banque par celui d'un fichier corrigé (même identifiant d'origine ou même nom). */
  const updateFromFile = async (file: File | undefined) => {
    if (!file || !leaveEdit()) return
    setBusy(true)
    try {
      const plan = await bank.planUpdate(file)
      const n = plan.updates.length
      const rest = `${plan.same} identique${plan.same > 1 ? 's' : ''}` + (plan.unknown ? `, ${plan.unknown} sans correspondance dans la banque (ignorée${plan.unknown > 1 ? 's' : ''})` : '')
      if (!n) return say(`Aucune question à mettre à jour : ${rest}.`)
      const names = plan.updates.slice(0, 8).map((q) => '• ' + (qName(q) || '(sans nom)')).join('\n')
      if (!confirm(`« ${file.name} » modifie ${n} question${n > 1 ? 's' : ''} de la banque (${rest}).\n\n${names}${n > 8 ? `\n… et ${n - 8} autre${n - 8 > 1 ? 's' : ''}` : ''}\n\nLa version actuelle de chacune restera dans son historique. Catégories, étiquettes, notes et examens ne changent pas. Continuer ?`)) return
      await bank.applyUpdate(plan, `Mise à jour depuis ${file.name}`)
      say(`${n} question${n > 1 ? 's' : ''} mise${n > 1 ? 's' : ''} à jour depuis « ${file.name} ».`)
    } catch (e) {
      alert('Mise à jour impossible : ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  useStartupLoad(bank, { importFiles, say, setBusy })
  const backup = useAutoBackup(bank)

  // ---- Sélection par cases à cocher et suppression en lot ----
  const pickedShown = filtered.filter((q) => picked.has(q.id))
  const togglePick = (id: string, range: boolean) => {
    const next = new Set(picked)
    const on = !next.has(id)
    const a = filtered.findIndex((q) => q.id === lastPick.current)
    const b = filtered.findIndex((q) => q.id === id)
    // Maj+clic : toute la plage depuis la dernière case cochée.
    if (range && a >= 0 && b >= 0) for (const q of filtered.slice(Math.min(a, b), Math.max(a, b) + 1)) on ? next.add(q.id) : next.delete(q.id)
    else on ? next.add(id) : next.delete(id)
    lastPick.current = id
    setPicked(next)
  }
  /** Déplace les questions cochées ; `target` vide = demander le chemin d'une nouvelle catégorie. */
  const movePicked = async (target: string) => {
    const moving = pickedShown
    if (!moving.length || !leaveEdit()) return
    let category = target
    if (target === NEW_CATEGORY) {
      const base = moving[0].category || categories[0]?.path || ''
      const typed = prompt('Chemin de la nouvelle catégorie (niveaux séparés par « › ») :', base ? categoryLabel(base) : '')?.trim()
      if (!typed) return
      const parts = typed.split('›').map((s) => s.trim()).filter(Boolean)
      if (!parts.length) return
      category = base ? mapCategory(base, () => parts) : '$course$/top/' + parts.map((s) => s.replace(/\//g, '//')).join('/')
    }
    const before = new Map(moving.map((q) => [q.id, q.category]))
    const n = await bank.moveQuestions(new Map(moving.map((q) => [q.id, category])))
    if (!n) return say('Ces questions sont déjà dans cette catégorie.')
    setPicked(new Set())
    say(`${n} question${n > 1 ? 's' : ''} déplacée${n > 1 ? 's' : ''} vers « ${categoryLabel(category)} ».`, async () => {
      await bank.moveQuestions(before)
      say(`${n} question${n > 1 ? 's' : ''} remise${n > 1 ? 's' : ''} dans ${n > 1 ? 'leur catégorie' : 'sa catégorie'} d’origine.`)
    })
  }
  const deletePicked = async () => {
    const gone = pickedShown
    if (!gone.length || !leaveEdit()) return
    if (!confirm(`Supprimer ${gone.length} question${gone.length > 1 ? 's' : ''} de la banque locale ?`)) return
    const examsBefore = exams
    await bank.removeQuestions(gone.map((q) => q.id))
    setPicked(new Set())
    if (gone.some((q) => q.id === sel)) setSel(null)
    say(`${gone.length} question${gone.length > 1 ? 's' : ''} supprimée${gone.length > 1 ? 's' : ''}.`, async () => {
      await bank.restore(gone, examsBefore)
      say(`${gone.length} question${gone.length > 1 ? 's' : ''} rétablie${gone.length > 1 ? 's' : ''}.`)
    })
  }

  const exportXml = (qs: Question[], label: string) => {
    if (!qs.length) return say('Aucune question à exporter.')
    download(`questions-${fileSafe(label)}-${stamp()}.xml`, serializeBank(qs, categories, fileData))
    say(`${qs.length} question${qs.length > 1 ? 's' : ''} exportée${qs.length > 1 ? 's' : ''} au format Moodle XML.`)
  }
  const examQuestions = (e: Exam) => e.items.map((id) => questions.find((q) => q.id === id)).filter((q): q is Question => !!q)
  const exportExam = (e: Exam) => {
    // Une catégorie au nom de l'examen : dans StudiUM, il suffit d'ajouter au test toutes les questions de cette catégorie.
    const prefix = /^\$\w+\$/.exec(questions[0]?.category ?? '')?.[0] ?? '$course$'
    const category = `${prefix}/top/${e.name.replace(/\//g, '//')}`
    exportXml(examQuestions(e).map((q) => ({ ...q, category })), e.name)
  }
  const doPrint = (e: Exam, corrige: boolean) => {
    setPrint({ exam: e, corrige })
    setTimeout(() => {
      window.print()
      setPrint(null)
    }, 400)
  }

  const createSuggestion = async (s: Suggestion) => {
    const prefix = /^\$\w+\$/.exec(questions[0]?.category ?? '')?.[0] ?? '$course$'
    const q = newQuestion('multichoice', `${prefix}/top/Questions suggérées/${(s.theme ?? 'Divers').replace(/\//g, '//')}`, bank.nextOrder())
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    const short = s.enonce.length > 60 ? s.enonce.slice(0, 60).replace(/\s+\S*$/, '') + '…' : s.enonce
    setText(q, 'name', { text: `${s.theme ?? 'Suggestion'} – ${short}`, files: [] })
    setText(q, 'questiontext', emptyRt('html', `<p>${esc(s.enonce)}</p>`))
    q.answers = s.options.map((o, i) => ({ k: uid(), fraction: i === s.bonne_reponse ? '100' : '0', rt: emptyRt('html', `<p>${esc(o)}</p>`), feedback: emptyRt('html'), extra: [] }))
    q.meta.review = { pertinence: s.pertinence_visee ?? '', direction: '', theme: s.theme ?? '', probleme: '', correction: '', cle: '', doublons: [], edited: true }
    setProp(q, 'single', 'true')
    const saved = await bank.saveQuestion(q)
    setCat(null)
    setView('bank')
    setSel(saved.id)
    setEditing(true)
  }
  /** Question de la banque dont l'énoncé est celui de la suggestion (déjà créée). */
  const byStatement = useMemo(() => new Map(questions.map((q) => [fold(plain(getText(q, 'questiontext')?.text)), q.id])), [questions])
  const existing = (s: Suggestion) => byStatement.get(fold(plain(s.enonce))) ?? null
  const exportNotes = (r: Report) => {
    download(r.name.replace(/\.json$/i, '') + `-notes-${stamp()}.json`, exportReport(r, questions), 'application/json')
    say('Notes exportées au format JSON.')
  }

  /** Depuis un examen : ouvre la question dans l'éditeur de la banque. */
  const editFromExam = (q: Question) => {
    if (!leaveEdit()) return
    setView('bank')
    setSel(q.id)
    setTab('preview')
    setEditing(true)
  }

  const create = async (type: string) => {
    if (!leaveEdit()) return
    const category = current?.category ?? categories[0]?.path ?? ''
    const q = await bank.saveQuestion(newQuestion(type, category, bank.nextOrder()))
    setView('bank')
    setSel(q.id)
    setEditing(true)
  }
  // ---- Propositions de l'assistant Claude ----
  const addProposal = async (p: Question) => {
    if (!leaveEdit()) return
    const category = current?.category ?? categories[0]?.path ?? ''
    const q = await bank.saveQuestion({ ...p, id: uid(), category, meta: { ...p.meta, status: 'brouillon', source: 'Claude', order: bank.nextOrder() } })
    clearFilters()
    setView('bank')
    setSel(q.id)
    say('Proposition ajoutée à la banque comme brouillon' + (category ? ` dans « ${categoryLabel(category)} ».` : '.'))
  }
  const replaceWithProposal = async (p: Question) => {
    if (!current || !leaveEdit()) return
    // La question garde son identité : catégorie, étiquettes, notes et place dans les examens.
    await bank.saveQuestion({ ...p, id: current.id, category: current.category, tags: current.tags, hasTags: current.hasTags, meta: current.meta }, 'Remplacée par une proposition de Claude')
    say('Question remplacée. L’ancienne version reste dans l’historique.')
  }

  const toggleExam = async (q: Question) => {
    let e = exam
    if (!e) {
      const name = prompt('Aucun examen en cours. Nom du nouvel examen :', 'Nouvel examen')
      if (!name) return
      e = { id: crypto.randomUUID(), name, items: [], created: Date.now() }
      setExamId(e.id)
    }
    await bank.saveExam({ ...e, items: e.items.includes(q.id) ? e.items.filter((i) => i !== q.id) : [...e.items, q.id] })
  }
  const save = useCallback(
    async (q: Question, note: string) => {
      await bank.saveQuestion(q, note)
      dirty.current = false
      setEditing(false)
      say('Question enregistrée (version précédente conservée dans l’historique).')
    },
    [bank.saveQuestion],
  )

  useBankKeys({ active: view === 'bank' && !editing, list: filtered, sel, current, select, edit: () => setEditing(true), toggleExam, search: searchInput })
  useEffect(() => {
    document.querySelector('.q-row.active')?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  if (!bank.loaded) return <div className="splash">Chargement de la banque…</div>

  return (
    <>
      <div
        className={'app' + (claude ? ' with-claude' : '')}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          importFiles([...e.dataTransfer.files])
        }}
      >
        <header>
          <span className="brand">QR StudiUM</span>
          <nav>
            <button className={view === 'bank' ? 'on' : ''} onClick={() => leaveEdit() && setView('bank')}>
              Banque <span className="count">{questions.length}</span>
            </button>
            <button className={view === 'exams' ? 'on' : ''} onClick={() => leaveEdit() && setView('exams')}>
              Examens <span className="count">{exams.length}</span>
            </button>
            {reports.length > 0 && (
              <button className={view === 'report' ? 'on' : ''} onClick={() => leaveEdit() && setView('report')}>
                Rapport
              </button>
            )}
          </nav>
          <span className="grow" />
          {view === 'bank' && (
            <label className="current-exam">
              Examen en cours
              <select value={examId ?? ''} onChange={(e) => setExamId(e.target.value || null)}>
                <option value="">(aucun)</option>
                {exams.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({e.items.length})
                  </option>
                ))}
              </select>
            </label>
          )}
          {view === 'bank' && exam && statsLabel(stats(examQuestions(exam), points)) && (
            <span className="exam-stats" title="Difficulté moyenne et temps total estimé de l’examen en cours">
              {statsLabel(stats(examQuestions(exam), points))}
            </span>
          )}
          {backup && backup !== 'error' && (
            <span className="backup" title="Sauvegarde automatique dans data_prive/sauvegardes">
              {backup === 'pending' ? 'Modifications à sauvegarder…' : backup === 'saving' ? 'Sauvegarde…' : `Sauvegardé à ${backup}`}
            </span>
          )}
          {backup === 'error' && (
            <span className="backup bad" title="Le dossier data_prive/sauvegardes n’a pas pu être écrit. Lancez l’application avec lancer.bat et exportez la banque à la main en attendant.">
              Sauvegarde impossible
            </span>
          )}
          <button className={claude ? 'on-claude' : ''} onClick={() => setClaude(!claude)} title="Demander à Claude de générer ou d’améliorer des questions">
            Claude
          </button>
          <button onClick={() => fileInput.current?.click()} disabled={busy}>
            {busy ? 'Import en cours…' : 'Importer (XML, JSON)'}
          </button>
          <input ref={fileInput} type="file" accept=".xml,.json" multiple hidden onChange={(e) => importFiles([...(e.target.files ?? [])]).then(() => (e.target.value = ''))} />
          <details className="menu">
            <summary>Nouvelle question</summary>
            <div>
              {CREATABLE.map((t) => (
                <button key={t} onClick={(e) => ((e.currentTarget.closest('details') as HTMLDetailsElement).open = false, create(t))}>
                  {typeLabel(t)}
                </button>
              ))}
            </div>
          </details>
          <ExportMenu
            shown={filtered.length}
            total={questions.length}
            reports={reports}
            exam={exam}
            busy={busy}
            onExportShown={() => exportXml(filtered, cat ? cat.split(SEP).pop()! : 'selection')}
            onExportAll={() => exportXml(questions, 'banque')}
            onExportNotes={exportNotes}
            onExportExam={exportExam}
            onUpdateFromFile={updateFromFile}
            onTidy={tidyAll}
            onRestoreBackup={restoreBackup}
            onClear={() => {
              bank.clear()
              // Au prochain lancement : repartir des fichiers d'origine, pas de la sauvegarde.
              try {
                localStorage.setItem(FRESH_KEY, '1')
              } catch {
                /* sans effet si le stockage est indisponible */
              }
              setSel(null)
            }}
          />
        </header>

        {view === 'exams' ? (
          <ExamsView bank={bank} examId={examId} setExamId={setExamId} onExport={exportExam} onPrint={doPrint} onEdit={editFromExam} onStudent={studentWindow.openExam} />
        ) : view === 'report' ? (
          <ReportView
            reports={reports}
            questions={questions}
            onCreate={createSuggestion}
            existing={existing}
            onOpen={(id) => {
              clearFilters()
              setView('bank')
              setSel(id)
            }}
            onExport={exportNotes}
            onShow={(d) => {
              setFilter('direction', d)
              setFilter('pertinence', '')
              setCat(null)
              setView('bank')
            }}
          />
        ) : !questions.length ? (
          <div className="empty">
            <h1>Aucune question pour l’instant</h1>
            <p>
              Dans StudiUM : <em>Banque de questions › Exporter › Format Moodle XML</em>, puis déposez le fichier ici (avec son rapport JSON s’il y en a un).
            </p>
            <button className="primary" onClick={() => fileInput.current?.click()}>
              Importer un fichier Moodle XML
            </button>
            <p className="hint">Les questions restent sur cet ordinateur (stockage local du navigateur). Rien n’est envoyé sur Internet, sauf ce que vous choisissez d’envoyer à l’assistant Claude.</p>
          </div>
        ) : (
          <main className="layout">
            <div className="col-grip g-side" {...grip('side', 1)} />
            <div className="col-grip g-list" {...grip('list', 1)} />
            <aside className="sidebar">
              <CategoryPanel tree={tree} cat={cat} setCat={setCat} total={questions.length} exam={exam} examTotal={examTotal} examCounts={examCounts} tools={categoryTools} />
              <FilterPanel filters={filters} set={setFilter} questions={questions} types={types} />
              <p className="hint keys">
                Clavier : ↑ ↓ naviguer · <kbd>e</kbd> modifier · <kbd>a</kbd> ajouter à l’examen · <kbd>/</kbd> rechercher
              </p>
            </aside>

            <section className="list">
              <div className="list-head">
                <input ref={searchInput} type="search" placeholder="Rechercher dans les énoncés, réponses, étiquettes…" value={filters.query} onChange={(e) => setFilter('query', e.target.value)} onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()} />
                <div className="bulk">
                  <label className="check" title="Cocher ou décocher toutes les questions affichées">
                    <input
                      type="checkbox"
                      checked={filtered.length > 0 && pickedShown.length === filtered.length}
                      ref={(el) => {
                        if (el) el.indeterminate = pickedShown.length > 0 && pickedShown.length < filtered.length
                      }}
                      onChange={(e) => setPicked(e.target.checked ? new Set(filtered.map((q) => q.id)) : new Set())}
                    />
                    {pickedShown.length ? `${pickedShown.length} sélectionnée${pickedShown.length > 1 ? 's' : ''}` : 'Tout cocher'}
                  </label>
                  <span className="grow" />
                  {pickedShown.length > 0 && (
                    <>
                      <button onClick={() => setPicked(new Set())}>Décocher</button>
                      <select className="move" value="" title="Déplacer les questions cochées vers une autre catégorie" onChange={(e) => e.target.value && movePicked(e.target.value)}>
                        <option value="">Déplacer ({pickedShown.length}) vers…</option>
                        {[...categories]
                          .sort((a, b) => a.path.localeCompare(b.path, 'fr'))
                          .map((c) => (
                            <option key={c.path} value={c.path}>
                              {shortLabel(c.path)}
                            </option>
                          ))}
                        <option value={NEW_CATEGORY}>+ Nouvelle catégorie…</option>
                      </select>
                      <button className="danger solid" onClick={deletePicked}>
                        Supprimer ({pickedShown.length})
                      </button>
                    </>
                  )}
                </div>
                <div className="list-count">
                  {filtered.length} question{filtered.length > 1 ? 's' : ''} · {+filtered.reduce((s, q) => s + points(q), 0).toFixed(2)} points
                  {statsLabel(stats(filtered, points)) && ' · ' + statsLabel(stats(filtered, points))}
                </div>
              </div>
              <div className="rows">
                {filtered.map((q) => (
                  <QuestionRow key={q.id} q={q} active={q.id === sel} picked={picked.has(q.id)} inExam={!!exam?.items.includes(q.id)} issues={issues.get(q.id) ?? []} onSelect={() => select(q.id)} onPick={(range) => togglePick(q.id, range)} onToggleExam={() => toggleExam(q)} />
                ))}
                {!filtered.length && <p className="hint pad">Aucune question ne correspond aux filtres.</p>}
              </div>
            </section>

            <section className="detail">
              {!current ? (
                <p className="hint pad">Sélectionnez une question dans la liste.</p>
              ) : editing ? (
                <QuestionEditor key={current.id} question={current} categories={categories} onSave={save} onCancel={() => leaveEdit()} onDirty={() => (dirty.current = true)} />
              ) : (
                <QuestionDetail
                  bank={bank}
                  q={current}
                  exam={exam}
                  issues={issues.get(current.id) ?? []}
                  shortLabel={shortLabel}
                  tab={tab}
                  setTab={setTab}
                  say={say}
                  onEdit={() => setEditing(true)}
                  onOpen={setSel}
                  onStudentWindow={studentWindow.openQuestion}
                  onToggleExam={() => toggleExam(current)}
                />
              )}
            </section>
          </main>
        )}
        {toast && (
          <div className="toast">
            {toast}
            {canUndo && <button onClick={runUndo}>Annuler</button>}
          </div>
        )}
      </div>
      <ClaudePanel grip={grip('claude', -1)} open={claude} onClose={() => setClaude(false)} current={view === 'bank' ? current : null} onAdd={addProposal} onReplace={replaceWithProposal} />
      {print && <PrintSheet exam={print.exam} questions={examQuestions(print.exam)} corrige={print.corrige} />}
    </>
  )
}
