// Menu « Exporter » de l'en-tête : exports Moodle XML et JSON, puis les opérations sur toute la banque
// (appliquer un fichier corrigé, nettoyer la mise en forme, restaurer la sauvegarde, vider).
import { useRef } from 'react'
import type { Exam } from './model'
import type { Report } from './report'

export function ExportMenu({
  shown,
  total,
  reports,
  exam,
  busy,
  onExportShown,
  onExportAll,
  onExportNotes,
  onExportExam,
  onUpdateFromFile,
  onTidy,
  onRestoreBackup,
  onClear,
}: {
  /** Nombre de questions affichées dans la liste (après filtres). */
  shown: number
  /** Nombre de questions de la banque. */
  total: number
  reports: Report[]
  /** Examen en cours, s'il y en a un. */
  exam: Exam | null
  busy: boolean
  onExportShown: () => void
  onExportAll: () => void
  onExportNotes: (r: Report) => void
  onExportExam: (e: Exam) => void
  onUpdateFromFile: (file: File | undefined) => Promise<void>
  onTidy: () => void
  onRestoreBackup: () => void
  /** Appelé une fois la confirmation donnée. */
  onClear: () => void
}) {
  const updateInput = useRef<HTMLInputElement>(null)
  return (
    <details className="menu">
      <summary>Exporter</summary>
      <div>
        <button onClick={onExportShown}>Les {shown} questions affichées</button>
        <button onClick={onExportAll}>Toute la banque ({total})</button>
        {reports.map((r) => (
          <button key={r.name} onClick={() => onExportNotes(r)}>
            Notes de révision (JSON)
          </button>
        ))}
        {exam && <button onClick={() => onExportExam(exam)}>L’examen « {exam.name} »</button>}
        <hr />
        <button disabled={busy || !total} title="Remplace le contenu des questions déjà dans la banque par celui d’un fichier Moodle XML corrigé. Les questions sont reconnues par leur identifiant d’origine ou leur nom ; rien n’est ajouté." onClick={() => updateInput.current?.click()}>
          Appliquer un fichier corrigé (XML)…
        </button>
        <button disabled={busy || !total} title="Retire les paragraphes vides et les sauts de ligne en trop (restes de copier-coller) dans les énoncés, réponses et rétroactions, ainsi que la mise en forme de traitement de texte dans les choix de réponse (titres, polices, gras intégral). Le texte ne change pas." onClick={onTidy}>
          Nettoyer la mise en forme…
        </button>
        <input ref={updateInput} type="file" accept=".xml" hidden onChange={(e) => onUpdateFromFile(e.target.files?.[0]).then(() => (e.target.value = ''))} />
        <button disabled={busy} title="Remplace la banque de ce navigateur par la sauvegarde la plus récente de data_prive/sauvegardes (pour reprendre le travail fait sur un autre ordinateur, par exemple)" onClick={onRestoreBackup}>
          Restaurer la dernière sauvegarde…
        </button>
        <button
          className="danger"
          onClick={() => {
            if (confirm('Vider complètement la banque locale (questions, examens, historique) ? Vos fichiers XML d’origine ne sont pas touchés.')) onClear()
          }}
        >
          Vider la banque locale
        </button>
      </div>
    </details>
  )
}
