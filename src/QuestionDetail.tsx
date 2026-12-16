// Panneau de droite de la banque quand une question est sélectionnée (hors modification) : barre d'actions,
// métadonnées, note de révision, distracteurs proposés, alertes, puis aperçu, vue étudiant ou historique.
import type { Say } from './appHooks'
import { History } from './History'
import type { Issue } from './lint'
import { LEVELS, levelInfo, levelOf, withLevel } from './levels'
import { type Exam, type Question, type Review, STATUS, type Status, categoryLabel, emptyReview, getProp, qName, typeLabel } from './model'
import { Issues, QuestionPreview } from './Preview'
import { ProposalBox } from './Proposals'
import { correctedCategory, sameTags, syncTags } from './report'
import { ReviewBox } from './ReviewPanel'
import { DIFFICULTY, points } from './scores'
import type { Bank } from './store'
import { StudentView } from './Student'

export type DetailTab = 'preview' | 'student' | 'history'

export function QuestionDetail({
  bank,
  q,
  exam,
  issues,
  shortLabel,
  tab,
  setTab,
  say,
  onEdit,
  onOpen,
  onStudentWindow,
  onToggleExam,
}: {
  bank: Bank
  q: Question
  /** Examen en cours, s'il y en a un. */
  exam: Exam | null
  issues: Issue[]
  /** Nom d'une catégorie dans les menus (sans les niveaux communs à toute la banque). */
  shortLabel: (path: string) => string
  tab: DetailTab
  setTab: (tab: DetailTab) => void
  say: Say
  /** Ouvre l'éditeur sur la question sélectionnée. */
  onEdit: () => void
  /** Change la question sélectionnée (`null` : aucune). */
  onOpen: (id: string | null) => void
  onStudentWindow: () => void
  onToggleExam: () => void
}) {
  const { categories, exams } = bank

  // ---- Notes de révision : les étiquettes et la catégorie suivent la note ----
  const changeReview = async (q: Question, review: Review, o: { category?: string | null; note?: string } = {}) => {
    const tags = syncTags(q.tags, review)
    const category = o.category ?? q.category
    if (sameTags(tags, q.tags) && category === q.category) return bank.updateMeta(q.id, { review })
    await bank.saveQuestion({ ...q, tags, category, meta: { ...q.meta, review } }, o.note ?? 'Note de révision mise à jour')
  }
  const markCorrected = async (q: Question) => {
    const r = q.meta.review
    if (!r) return
    const category = correctedCategory(q.category, r.pertinence, categories.map((c) => c.path))
    await changeReview(q, { ...r, direction: 'Garder', probleme: '', correction: '', cle: '', edited: true }, { category, note: 'Question corrigée' })
    say('Marquée comme corrigée' + (category ? ` et déplacée vers « ${categoryLabel(category)} ».` : '. Sa catégorie n’a pas changé.'))
  }
  const removeReview = async (q: Question) => {
    const r = q.meta.review
    if (!r || !confirm('Supprimer la note de révision de cette question ?')) return
    await changeReview(q, { ...emptyReview(), origine: r.origine, theme: r.theme, doublons: r.doublons, edited: true, removed: true }, { note: 'Note de révision supprimée' })
  }

  return (
    <div className="detail-body">
      <div className="detail-bar">
        <button className="primary" onClick={onEdit}>
          Modifier
        </button>
        <button onClick={async () => { const c = await bank.duplicate(q.id); if (c) { onOpen(c.id); onEdit() } }}>Dupliquer en variante</button>
        <button onClick={onStudentWindow} title="Ouvre la question telle que l’étudiant la voit, dans une fenêtre à part. La même fenêtre est réutilisée et suit la question sélectionnée.">
          Vue étudiant ↗
        </button>
        <button onClick={onToggleExam}>{exam?.items.includes(q.id) ? 'Retirer de l’examen' : 'Ajouter à l’examen'}</button>
        <select
          className="move"
          value=""
          title="Changer la question de catégorie"
          onChange={async (e) => {
            const category = e.target.value
            if (!category || category === q.category) return
            await bank.saveQuestion({ ...q, category }, 'Changement de catégorie')
            say(`Déplacée vers « ${categoryLabel(category)} ».`)
          }}
        >
          <option value="">Déplacer vers…</option>
          {[...categories]
            .sort((a, b) => a.path.localeCompare(b.path, 'fr'))
            .map((c) => (
              <option key={c.path} value={c.path} disabled={c.path === q.category}>
                {shortLabel(c.path)}
              </option>
            ))}
        </select>
        <span className="grow" />
        <button
          className="danger"
          onClick={() => {
            if (confirm(`Supprimer définitivement « ${qName(q)} » de la banque locale ?`)) {
              bank.removeQuestion(q.id)
              onOpen(null)
            }
          }}
        >
          Supprimer
        </button>
      </div>
      <h2>{qName(q) || '(sans nom)'}</h2>
      <div className="meta">
        <span className={'badge t-' + q.type}>{typeLabel(q.type)}</span>
        <span>{+points(q).toFixed(2)} pt</span>
        <span title={q.category}>{categoryLabel(q.category)}</span>
        {getProp(q, 'idnumber') && <span>ID : {getProp(q, 'idnumber')}</span>}
        {q.tags.map((t) => (
          <span key={t} className="tag">
            {t}
          </span>
        ))}
      </div>
      <div className="meta">
        <select value={q.meta.status} onChange={(e) => bank.updateMeta(q.id, { status: e.target.value as Status })}>
          {Object.entries(STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          value={levelOf(q)}
          title={levelOf(q) ? levelInfo(levelOf(q))!.hint : 'Niveau cognitif : ce que l’étudiant doit faire pour répondre (étiquette exportée vers StudiUM)'}
          onChange={async (e) => {
            await bank.saveQuestion(withLevel(q, e.target.value), 'Niveau modifié')
          }}
        >
          <option value="">Niveau —</option>
          {LEVELS.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
        </select>
        <select value={q.meta.difficulty ?? ''} title="Difficulté, de 1 (rappel) à 5 (synthèse)" onChange={(e) => bank.updateMeta(q.id, { difficulty: e.target.value ? +e.target.value : undefined })}>
          <option value="">Difficulté —</option>
          {[1, 2, 3, 4, 5].map((d) => (
            <option key={d} value={d}>
              {d} – {DIFFICULTY[d]}
            </option>
          ))}
        </select>
        <label className="minutes" title="Temps de réponse estimé, en minutes">
          <input key={q.id + ':' + (q.meta.minutes ?? '')} type="number" min="0" step="0.5" defaultValue={q.meta.minutes ?? ''} placeholder="—" onBlur={(e) => (+e.target.value || undefined) !== q.meta.minutes && bank.updateMeta(q.id, { minutes: +e.target.value || undefined })} />
          min
        </label>
        <input key={q.id} className="grow" placeholder="Note privée (non exportée)" defaultValue={q.meta.note} onBlur={(e) => e.target.value !== q.meta.note && bank.updateMeta(q.id, { note: e.target.value })} />
      </div>
      {exams.some((e) => e.items.includes(q.id)) && (
        <div className="meta">
          Utilisée dans :{' '}
          {exams
            .filter((e) => e.items.includes(q.id))
            .map((e) => e.name)
            .join(', ')}
        </div>
      )}
      <ReviewBox q={q} onChange={(review) => changeReview(q, review)} onCorrected={() => markCorrected(q)} onRemove={() => removeReview(q)} />
      <ProposalBox
        q={q}
        onEdit={() => onEdit()}
        onApply={async (next) => {
          await bank.saveQuestion(next, 'Distracteurs proposés appliqués')
          say('Distracteurs remplacés. L’ancienne version reste dans l’historique.')
        }}
        onDismiss={() => {
          const { proposal: _gone, ...meta } = q.meta
          bank.saveMeta(q.id, meta)
        }}
      />
      <Issues issues={issues} />
      <div className="tabs">
        <button className={tab === 'preview' ? 'on' : ''} onClick={() => setTab('preview')}>
          Aperçu avec corrigé
        </button>
        <button className={tab === 'student' ? 'on' : ''} onClick={() => setTab('student')} title="La question telle que l’étudiant la voit et y répond dans StudiUM">
          Vue étudiant
        </button>
        <button className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>
          Historique
        </button>
      </div>
      {tab === 'preview' ? <QuestionPreview q={q} /> : tab === 'student' ? <StudentView key={q.id + ':' + q.meta.modified} q={q} /> : <History q={q} onRestore={(snap) => bank.saveQuestion({ ...snap, meta: { ...q.meta } }, 'Restauration d’une version antérieure')} />}
    </div>
  )
}
