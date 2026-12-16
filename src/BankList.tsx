// Morceaux de l'écran « Banque » sans état propre : filtres de la colonne de gauche et ligne d'une question.
import type { CategoryNode, Filters } from './bankView'
import type { useCategoryTools } from './categoryTools'
import { type Issue, worst } from './lint'
import { LEVELS, levelInfo, levelOf } from './levels'
import { type Exam, type Question, STATUS, getText, plain, qName, typeLabel, typeShort } from './model'
import { pertinenceOf } from './report'
import { DIRECTIONS, PERTINENCES, directionClass } from './ReviewPanel'
import { DIFFICULTY, scoreLabel } from './scores'

type CategoryTools = ReturnType<typeof useCategoryTools>

/** Colonne de gauche : outils sur les catégories, puis l'arbre ; chaque ligne rappelle combien de ses questions sont dans l'examen en cours. */
export function CategoryPanel({ tree, cat, setCat, total, exam, examTotal, examCounts, tools }: { tree: CategoryNode[]; /** Catégorie sélectionnée (clé de nœud) ; `null` : toutes. */ cat: string | null; setCat: (key: string | null) => void; /** Nombre de questions de la banque. */ total: number; exam: Exam | null; examTotal: number; examCounts: Map<string, number>; tools: CategoryTools }) {
  const { activeNode, emptyPaths } = tools
  const picks = (n: number) => exam && <span className={'in-exam' + (n ? '' : ' none')} title={`${n} question${n > 1 ? 's' : ''} de cette catégorie dans l’examen « ${exam.name} »`}>({n})</span>
  return (
    <>
    <div className="side-title">Catégories</div>
    <div className="cat-tools">
      <button disabled={!activeNode || activeNode.label.startsWith('(')} title={activeNode ? 'Renommer la catégorie sélectionnée' : 'Sélectionnez d’abord une catégorie'} onClick={tools.renameCategory}>
        Renommer
      </button>
      <button title="Rechercher et remplacer dans les noms de toutes les catégories (par exemple retirer « Cours 03 – »)" onClick={tools.replaceInCategories}>
        Remplacer…
      </button>
      {emptyPaths.length > 0 && (
        <button className="danger" title="Supprimer les catégories qui ne contiennent plus aucune question" onClick={tools.removeEmptyCategories}>
          Vides ({emptyPaths.length}) ✕
        </button>
      )}
    </div>
    <button className={'cat' + (cat === null ? ' active' : '')} onClick={() => setCat(null)}>
      <span className="grow">Toutes les questions</span>
      {picks(examTotal)}
      <span className="count">{total}</span>
    </button>
    {tree.map((n) => (
      <button key={n.key} className={'cat' + (cat === n.key ? ' active' : '')} style={{ paddingLeft: 10 + n.depth * 14 }} onClick={() => setCat(n.key)} title={n.label}>
        <span className="grow">{n.label}</span>
        {picks(examCounts.get(n.key) ?? 0)}
        <span className="count">{n.count}</span>
      </button>
    ))}
    </>
  )
}

/** Filtres de la liste. Ceux qui portent sur une information facultative n'apparaissent que si une question la possède. */
export function FilterPanel({ filters: f, set, questions, types }: { filters: Filters; set: <K extends keyof Filters>(key: K, value: Filters[K]) => void; questions: Question[]; types: string[] }) {
  return (
    <>
      <div className="side-title">Filtres</div>
      <select value={f.type} onChange={(e) => set('type', e.target.value)}>
        <option value="">Tous les types</option>
        {types.map((t) => (
          <option key={t} value={t}>
            {typeLabel(t)}
          </option>
        ))}
      </select>
      <select value={f.status} onChange={(e) => set('status', e.target.value)}>
        <option value="">Tous les statuts</option>
        <option value="aucun">Sans statut</option>
        <option value="brouillon">Brouillon</option>
        <option value="a_reviser">À réviser</option>
        <option value="validee">Validée</option>
      </select>
      {questions.some((q) => q.meta.review && !q.meta.review.removed) && (
        <>
          <select value={f.direction} onChange={(e) => set('direction', e.target.value)}>
            <option value="">Toutes les directions</option>
            {DIRECTIONS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <select value={f.pertinence} onChange={(e) => set('pertinence', e.target.value)}>
            <option value="">Toutes les pertinences</option>
            {PERTINENCES.map((d) => (
              <option key={d} value={d}>
                Pertinence {d.toLowerCase()}
              </option>
            ))}
          </select>
        </>
      )}
      {questions.some((q) => levelOf(q)) && (
        <select value={f.level} onChange={(e) => set('level', e.target.value)}>
          <option value="">Tous les niveaux</option>
          {LEVELS.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
          <option value="aucun">Sans niveau</option>
        </select>
      )}
      {questions.some((q) => q.meta.difficulty) && (
        <select value={f.difficulty} onChange={(e) => set('difficulty', e.target.value)}>
          <option value="">Toutes les difficultés</option>
          {[1, 2, 3, 4, 5].map((d) => (
            <option key={d} value={d}>
              Difficulté {d} – {DIFFICULTY[d]}
            </option>
          ))}
          <option value="aucune">Sans difficulté</option>
        </select>
      )}
      <label className="check">
        <input type="checkbox" checked={f.issues} onChange={(e) => set('issues', e.target.checked)} />
        Avec alertes seulement
      </label>
      {questions.some((q) => q.meta.proposal) && (
        <label className="check">
          <input type="checkbox" checked={f.proposal} onChange={(e) => set('proposal', e.target.checked)} />
          Avec distracteurs proposés ({questions.filter((q) => q.meta.proposal).length})
        </label>
      )}
    </>
  )
}

/** Ligne d'une question dans la liste : case à cocher, type, nom, extrait, pastilles et bouton d'examen. */
export function QuestionRow({ q, active, picked, inExam, issues, onSelect, onPick, onToggleExam }: { q: Question; active: boolean; picked: boolean; inExam: boolean; issues: Issue[]; onSelect: () => void; /** `range` : Maj était enfoncée (cocher toute la plage). */ onPick: (range: boolean) => void; onToggleExam: () => void }) {
  const level = worst(issues)
  return (
    <div className={'q-row' + (active ? ' active' : '') + (picked ? ' picked' : '')} onClick={onSelect}>
      <input type="checkbox" className="pick" title="Sélectionner (Maj+clic pour une plage)" checked={picked} onClick={(e) => e.stopPropagation()} onChange={(e) => onPick((e.nativeEvent as MouseEvent).shiftKey)} />
      <span className={'badge t-' + q.type}>{typeShort(q.type)}</span>
      <div className="grow q-main">
        <div className="q-name">
          {q.meta.status && <span className={'dot s-' + q.meta.status} title={STATUS[q.meta.status]} />}
          {qName(q) || '(sans nom)'}
        </div>
        <div className="q-snippet">{plain(getText(q, 'questiontext')?.text).slice(0, 140)}</div>
      </div>
      {levelOf(q) && <span className="level" title={'Niveau : ' + levelInfo(levelOf(q))!.label + ' — ' + levelInfo(levelOf(q))!.hint}>{levelInfo(levelOf(q))!.short}</span>}
      {scoreLabel(q) && <span className={'score d' + (q.meta.difficulty ?? 0)} title={(q.meta.difficulty ? `Difficulté ${q.meta.difficulty} sur 5 (${DIFFICULTY[q.meta.difficulty]})` : 'Difficulté non notée') + (q.meta.minutes ? ` · temps estimé ${q.meta.minutes} min` : '')}>{scoreLabel(q)}</span>}
      {pertinenceOf(q) && <span className="pert" title={'Pertinence ' + pertinenceOf(q).toLowerCase()}>{pertinenceOf(q)[0]}</span>}
      {(q.meta.review?.direction === 'Améliorer' || q.meta.review?.direction === 'Corriger avant usage') && (
        <span className={'chip ' + directionClass(q.meta.review.direction)} title={q.meta.review.probleme}>
          {q.meta.review.direction === 'Améliorer' ? 'Améliorer' : 'À corriger'}
        </span>
      )}
      {q.meta.proposal && <span className={'chip ' + (q.meta.proposal.priorite === 'haute' ? 'fix' : q.meta.proposal.priorite === 'moyenne' ? 'improve' : 'low')} title={'Distracteurs proposés : ' + q.meta.proposal.probleme}>Distr.</span>}
      {level && <span className={'flag ' + level} title={issues.map((i) => i.msg).join('\n')}>!</span>}
      <button className={'add' + (inExam ? ' on' : '')} title={inExam ? 'Retirer de l’examen en cours' : 'Ajouter à l’examen en cours'} onClick={(e) => (e.stopPropagation(), onToggleExam())}>
        {inExam ? '✓' : '+'}
      </button>
    </div>
  )
}
