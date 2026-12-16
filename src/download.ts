// Téléchargement d'un fichier produit par l'application, et noms de fichiers exportés.

export function download(name: string, xml: string, type = 'application/xml') {
  const url = URL.createObjectURL(new Blob([xml], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Horodatage en heure locale pour les noms de fichiers exportés. */
export const stamp = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

export const fileSafe = (s: string) => s.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) || 'questions'
