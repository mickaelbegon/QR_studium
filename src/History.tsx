// Onglet « Historique » d'une question : ses versions antérieures, à consulter ou à restaurer.
import { useEffect, useState } from 'react'
import * as db from './db'
import type { Question, Version } from './model'
import { QuestionPreview } from './Preview'

export function History({ q, onRestore }: { q: Question; onRestore: (snapshot: Question) => void }) {
  const [versions, setVersions] = useState<Version[] | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  useEffect(() => {
    setVersions(null)
    setOpen(null)
    db.getVersions(q.id).then(setVersions)
  }, [q.id, q.meta.modified])

  if (!versions) return <p className="hint">Chargement…</p>
  if (!versions.length) return <p className="hint">Aucune version antérieure : la question n’a pas été modifiée dans l’application.</p>
  return (
    <div className="history">
      {versions.map((v) => (
        <div key={v.vid} className="version">
          <div className="row">
            <button onClick={() => setOpen(open === v.vid ? null : v.vid!)}>{open === v.vid ? 'Masquer' : 'Voir'}</button>
            <span className="grow">
              Version du {new Date(v.date).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short' })}
              {v.note && <em> — remplacée avec la note : {v.note}</em>}
            </span>
            <button onClick={() => confirm('Restaurer cette version ? La version actuelle sera conservée dans l’historique.') && onRestore(v.snapshot)}>Restaurer</button>
          </div>
          {open === v.vid && <QuestionPreview q={v.snapshot} />}
        </div>
      ))}
    </div>
  )
}
