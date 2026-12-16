// Vue étudiant : la question telle qu'elle se présente dans un test StudiUM (Moodle),
// avec des réponses que l'on peut choisir, puis « Vérifier » pour voir note et rétroactions.
import { useMemo, useRef, useState } from 'react'
import { parseCloze } from './cloze'
import { dragBoxes } from './dragbox'
import { DdBoard } from './DdBoard'
import { gradeDd, readDd } from './ddimage'
import { renderRt } from './files'
import { type ClozeGiven, bestChoice, bestClozeAnswer, bestNumerical, bestPairs, bestShortAnswer, clozeExpected, clozeFraction, gradeChoice, gradeClozePart, gradeDragText, gradeMatching, gradeShortAnswer } from './grading'
import { getUnits, gradeNumerical, unitChoice } from './units'
import { type Answer, type Question, type RichText, getProp, getText, plain } from './model'
import { Html } from './Preview'
import { points } from './scores'

const fr = (n: number) => n.toFixed(2).replace('.', ',')
const isOn = (v: string | undefined) => v === 'true' || v === '1'

function shuffle<T>(a: T[]): T[] {
  const b = [...a]
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[b[i], b[j]] = [b[j], b[i]]
  }
  return b
}

function roman(n: number): string {
  const map: [number, string][] = [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
  let s = ''
  for (const [v, r] of map) while (n >= v) {
    s += r
    n -= v
  }
  return s
}

/** Numérotation des choix selon le réglage Moodle « answernumbering ». */
function numbering(style: string | undefined, i: number): string {
  switch (style) {
    case 'none':
      return ''
    case 'ABCD':
      return String.fromCharCode(65 + i) + '.'
    case '123':
      return i + 1 + '.'
    case 'iii':
      return roman(i + 1) + '.'
    case 'IIII':
      return roman(i + 1).toUpperCase() + '.'
    default:
      return String.fromCharCode(97 + i) + '.'
  }
}

/** Ce que contient le champ d'un trou cloze (zone de texte, menu, ou groupe de cases) ; `null` si le champ est absent. */
function readClozeField(root: HTMLElement, i: number): ClozeGiven | null {
  const el = root.querySelector<HTMLElement>(`[data-cz="${i}"]`)
  if (!el) return null
  if (el instanceof HTMLInputElement) return { field: 'text', value: el.value }
  if (el instanceof HTMLSelectElement) return { field: 'menu', value: el.value }
  return { field: 'boxes', values: [...el.querySelectorAll<HTMLInputElement>('input:checked')].map((x) => +x.value) }
}

export function StudentView({ q, number = 1 }: { q: Question; number?: number }) {
  const [attempt, setAttempt] = useState(0)
  return <Attempt key={attempt} q={q} number={number} onRetry={() => setAttempt(attempt + 1)} />
}

function Attempt({ q, number, onRetry }: { q: Question; number: number; onRetry: () => void }) {
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [pairs, setPairs] = useState<Record<string, string>>({})
  const [typed, setTyped] = useState('')
  const [unit, setUnit] = useState('')
  const [placed, setPlaced] = useState<Record<number, number>>({})
  const [held, setHeld] = useState<number | null>(null)
  const [result, setResult] = useState<{ fraction: number | null; answered: boolean } | null>(null)
  const inline = useRef<HTMLDivElement>(null)

  const type = q.type
  const single = getProp(q, 'single') !== 'false'
  // Glisser-déposer sur image : la seule présence de la balise <shuffleanswers> active le mélange.
  const mix = q.type === 'ddimageortext' ? getProp(q, 'shuffleanswers') !== undefined : isOn(getProp(q, 'shuffleanswers'))
  const max = points(q)
  const text = getText(q, 'questiontext')
  const interactiveText = type === 'cloze' || type === 'ddwtos'

  // L'ordre est tiré une fois par tentative, comme pour un étudiant.
  const answers = useMemo(() => (type === 'truefalse' ? [...q.answers].sort((a) => (a.rt.text.trim() === 'true' ? -1 : 1)) : mix ? shuffle(q.answers) : q.answers), [])
  const rows = useMemo(() => {
    const filled = q.subquestions.filter((s) => plain(s.rt.text) || s.rt.files.length)
    return mix ? shuffle(filled) : filled
  }, [])
  const choices = useMemo(() => shuffle([...new Set(q.subquestions.map((s) => s.answer.trim()).filter(Boolean))]), [])
  const drags = useMemo(() => (type === 'ddwtos' ? dragBoxes(q).map((b) => b.box.text) : []), [])
  const parts = useMemo(() => (type === 'cloze' ? parseCloze(text?.text ?? '') : []), [])
  const dd = useMemo(() => (type === 'ddimageortext' ? readDd(q) : null), [])
  const ddOrder = useMemo(() => (dd ? (mix ? shuffle(dd.drags) : dd.drags).map((d) => d.no) : []), [])

  const inlineHtml = useMemo(() => {
    if (type === 'cloze') return renderRt(text, { cloze: true, interactive: true })
    if (type !== 'ddwtos') return ''
    // Les choix sont mélangés seulement si la question le demande (sinon : ordre de l'éditeur).
    const order = drags.map((d, k) => ({ d, k }))
    const options = (mix ? shuffle(order) : order).map(({ d, k }) => `<option value="${k + 1}">${plain(d).replace(/</g, '&lt;')}</option>`).join('')
    const rt: RichText = { ...(text ?? { text: '', files: [] }), text: (text?.text ?? '').replace(/\[\[(\d+)\]\]/g, (_, n) => `<select class="cz" data-dd="${n}"><option value=""></option>${options}</select>`) }
    return renderRt(rt)
  }, [])

  const check = () => {
    let fraction: number | null = null
    let answered = true
    if (type === 'multichoice' || type === 'truefalse') {
      ;({ fraction, answered } = gradeChoice(q.answers, picked))
    } else if (type === 'matching') {
      ;({ fraction, answered } = gradeMatching(rows, pairs))
    } else if (type === 'shortanswer' || type === 'numerical') {
      answered = typed.trim() !== ''
      if (type === 'numerical') fraction = answered ? gradeNumerical(q, typed, unit).fraction : 0
      else fraction = answered ? gradeShortAnswer(q, typed) : 0
    } else if (type === 'cloze' && inline.current) {
      const root = inline.current
      const grades = parts.map((p, i) => gradeClozePart(p, readClozeField(root, i)))
      answered = grades.some((g) => g.answered)
      fraction = clozeFraction(parts, grades)
      parts.forEach((p, i) => {
        const g = grades[i]
        const el = root.querySelector<HTMLElement>(`[data-cz="${i}"]`)
        if (el) {
          el.classList.add(g.fraction >= 1 ? 'cz-ok' : g.fraction > 0 ? 'cz-part' : 'cz-bad')
          const right = clozeExpected(p)
          el.title = [g.feedback && plain(g.feedback), right.length && 'Réponse attendue : ' + right.join(' ou ')].filter(Boolean).join(' — ')
        }
      })
    } else if (dd) {
      answered = Object.keys(placed).length > 0
      fraction = gradeDd(dd, placed)
      setHeld(null)
    } else if (type === 'ddwtos' && inline.current) {
      const selects = [...inline.current.querySelectorAll<HTMLSelectElement>('select[data-dd]')]
      const g = gradeDragText(q, selects.map((s) => ({ given: s.value, expected: s.dataset.dd })))
      selects.forEach((s, i) => s.classList.add(g.good[i] ? 'cz-ok' : 'cz-bad'))
      ;({ fraction, answered } = g)
    }
    inline.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select').forEach((el) => (el.disabled = true))
    setResult({ fraction, answered })
  }

  /** Remplit la question avec les réponses qui donnent la note maximale (sans la valider). */
  const fill = () => {
    if (type === 'multichoice' || type === 'truefalse') {
      setPicked(new Set(bestChoice(q)))
    } else if (type === 'matching') {
      setPairs(bestPairs(rows))
    } else if (type === 'shortanswer') {
      const best = bestShortAnswer(q)
      if (best !== null) setTyped(best)
    } else if (type === 'numerical') {
      const best = bestNumerical(q)
      if (best) {
        setTyped(best.typed)
        if (best.unit !== undefined) setUnit(best.unit)
      }
    } else if (type === 'cloze' && inline.current) {
      const root = inline.current
      parts.forEach((p, i) => {
        const el = root.querySelector<HTMLElement>(`[data-cz="${i}"]`)
        const best = bestClozeAnswer(p)
        if (!el || !best) return
        if (el instanceof HTMLInputElement) el.value = best.text
        else if (el instanceof HTMLSelectElement) el.value = String(best.index)
        else
          el.querySelectorAll<HTMLInputElement>('input').forEach((x) => {
            x.checked = x.type === 'checkbox' ? best.checked.includes(+x.value) : +x.value === best.index
          })
      })
    } else if (dd) {
      setPlaced(Object.fromEntries(dd.drops.map((z) => [z.no, z.choice])))
      setHeld(null)
    } else if (type === 'ddwtos' && inline.current) {
      inline.current.querySelectorAll<HTMLSelectElement>('select[data-dd]').forEach((x) => (x.value = x.dataset.dd ?? ''))
    }
  }

  const done = result !== null
  const f = result?.fraction ?? null
  const state = !done ? 'Pas encore répondu' : f === null ? 'Terminé' : !result!.answered ? 'Non répondue' : f >= 0.999 ? 'Correct' : f > 0 ? 'Partiellement correct' : 'Incorrect'
  const stateClass = !done || f === null ? '' : f >= 0.999 ? 'ok' : f > 0 ? 'part' : 'bad'
  const combined = !done || f === null ? undefined : getText(q, f >= 0.999 ? 'correctfeedback' : f > 0 ? 'partiallycorrectfeedback' : 'incorrectfeedback')
  const rightAnswers = q.answers.filter((a) => (parseFloat(a.fraction) || 0) > 0)
  const answerLabel = (a: Answer) => (type === 'truefalse' ? (a.rt.text.trim() === 'true' ? 'Vrai' : 'Faux') : plain(a.rt.text))
  // Question numérique dont l'unité se choisit dans une liste.
  const unitSelect = type === 'numerical' && unitChoice(q) && (
    <select className="cz" value={unit} disabled={done} onChange={(e) => setUnit(e.target.value)}>
      <option value="">Unité…</option>
      {getUnits(q).map((u) => (
        <option key={u.name}>{u.name}</option>
      ))}
    </select>
  )
  const toggle = (a: Answer) => {
    if (done) return
    const next = new Set(type === 'truefalse' || single ? [] : picked)
    picked.has(a.k) && !(type === 'truefalse' || single) ? next.delete(a.k) : next.add(a.k)
    setPicked(next)
  }

  if (type === 'description')
    return (
      <div className="stu">
        <div className="stu-info">
          <div className="stu-no">Description</div>
        </div>
        <div className="stu-content">
          <div className="stu-formulation">
            <Html rt={text} />
          </div>
        </div>
      </div>
    )

  return (
    <div className="stu">
      <div className="stu-info">
        <div className="stu-no">
          Question <strong>{number}</strong>
        </div>
        <div className={'stu-state ' + stateClass}>{state}</div>
        <div className="stu-grade">{done && f !== null ? `Note de ${fr(f * max)} sur ${fr(max)}` : `Noté sur ${fr(max)}`}</div>
      </div>

      <div className="stu-content">
        <div className="stu-formulation">
          {interactiveText ? <div ref={inline} className="html" dangerouslySetInnerHTML={{ __html: inlineHtml }} /> : <Html rt={text} />}

          {(type === 'multichoice' || type === 'truefalse') && (
            <>
              {(type === 'truefalse' || isOn(getProp(q, 'showstandardinstruction'))) && <div className="stu-prompt">{type === 'truefalse' || single ? 'Veuillez choisir une réponse.' : 'Veuillez choisir au moins une réponse.'}</div>}
              <div className="stu-answers">
                {answers.map((a, i) => {
                  const on = picked.has(a.k)
                  const frac = parseFloat(a.fraction) || 0
                  return (
                    <label key={a.k} className={'stu-answer' + (done && on ? (frac > 0 ? ' ok' : ' bad') : '')}>
                      <input type={type === 'truefalse' || single ? 'radio' : 'checkbox'} checked={on} disabled={done} onChange={() => toggle(a)} />
                      {type !== 'truefalse' && numbering(getProp(q, 'answernumbering'), i) && <span className="stu-num">{numbering(getProp(q, 'answernumbering'), i)}</span>}
                      <div className="grow">
                        {type === 'truefalse' ? answerLabel(a) : <Html rt={a.rt} />}
                        {done && on && plain(a.feedback?.text) && <Html className="stu-specific" rt={a.feedback} />}
                      </div>
                      {done && on && <span className="stu-icon">{frac > 0 ? '✓' : '✗'}</span>}
                    </label>
                  )
                })}
              </div>
            </>
          )}

          {type === 'matching' && (
            <table className="stu-match">
              <tbody>
                {rows.map((s) => {
                  const good = pairs[s.k] === s.answer.trim()
                  return (
                    <tr key={s.k}>
                      <td>
                        <Html rt={s.rt} />
                      </td>
                      <td>
                        <select className={done ? (good ? 'cz-ok' : 'cz-bad') : ''} value={pairs[s.k] ?? ''} disabled={done} onChange={(e) => setPairs({ ...pairs, [s.k]: e.target.value })}>
                          <option value="">Choisir…</option>
                          {choices.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                        {done && <span className="stu-icon">{good ? ' ✓' : ' ✗'}</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}

          {(type === 'shortanswer' || type === 'numerical') && (
            <div className="stu-typed">
              <label>
                Réponse : {unitSelect && getProp(q, 'unitsleft') === '1' && unitSelect}
                <input className={done ? (f! >= 0.999 ? 'cz-ok' : f! > 0 ? 'cz-part' : 'cz-bad') : ''} value={typed} disabled={done} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && check()} />
                {unitSelect && getProp(q, 'unitsleft') !== '1' && unitSelect}
              </label>
            </div>
          )}

          {dd && (
            <DdBoard
              model={dd}
              mode="student"
              placed={placed}
              held={held}
              done={done}
              order={ddOrder}
              onHold={setHeld}
              onPlace={(drop, drag) => {
                const next = { ...placed }
                if (drag === null) delete next[drop]
                else next[drop] = drag
                setPlaced(next)
              }}
            />
          )}

          {type === 'essay' && <textarea className="stu-essay" rows={8} disabled={done} placeholder="L’étudiant rédige sa réponse ici (correction manuelle)." />}
        </div>

        {done && (
          <div className="stu-outcome">
            {f !== null && <div className={'stu-verdict ' + stateClass}>{!result!.answered ? 'Aucune réponse donnée.' : state + '.'}</div>}
            {plain(combined?.text) && <Html rt={combined} />}
            {plain(getText(q, 'generalfeedback')?.text) && <Html rt={getText(q, 'generalfeedback')} />}
            {(type === 'multichoice' || type === 'truefalse') && rightAnswers.length > 0 && (
              <div className="stu-right">
                {rightAnswers.length > 1 ? 'Les réponses correctes sont : ' : 'La réponse correcte est : '}
                {rightAnswers.map(answerLabel).join(' ; ')}
              </div>
            )}
            {type === 'matching' && <div className="stu-right">La réponse correcte est : {rows.map((s) => `${plain(s.rt.text)} → ${s.answer}`).join(' ; ')}</div>}
            {(type === 'shortanswer' || type === 'numerical') && rightAnswers[0] && <div className="stu-right">La réponse correcte est : {rightAnswers[0].rt.text}</div>}
            {type === 'ddwtos' && <div className="stu-right">La réponse correcte est : {drags.map((d) => `[${plain(d)}]`).join(' ')}</div>}
            {dd && <div className="stu-right">La réponse correcte est : {dd.drops.map((z) => `${z.no} → ${dd.drags.find((d) => d.no === z.choice)?.text ?? '?'}`).join(' ; ')}</div>}
            {type === 'cloze' && <div className="stu-right">Survolez chaque champ pour voir sa rétroaction et la réponse attendue.</div>}
          </div>
        )}

        <div className="stu-actions">
          {!done ? (
            <>
              <button className="primary" onClick={check}>
                Vérifier
              </button>
              {type !== 'essay' && (
                <button onClick={fill} title="Remplit la question avec les réponses attendues ; cliquez ensuite sur « Vérifier » pour voir la note et les rétroactions.">
                  Remplir les bonnes réponses
                </button>
              )}
            </>
          ) : (
            <button onClick={onRetry}>Recommencer{mix ? ' (nouvel ordre)' : ''}</button>
          )}
          <span className="hint">Aperçu approché du rendu StudiUM : l’habillage exact dépend du thème et des réglages du test.</span>
        </div>
      </div>
    </div>
  )
}
