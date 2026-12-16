// Petits utilitaires pour monter des composants React dans jsdom sans @testing-library :
// createRoot + act, et quelques gestes (clic, saisie dans un champ contrôlé, choix dans une liste).
import { act, type ReactNode } from 'react'
import { type Root, createRoot } from 'react-dom/client'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

export interface Mounted {
  container: HTMLDivElement
  root: Root
  rerender: (ui: ReactNode) => Promise<void>
  unmount: () => Promise<void>
}

const mounted = new Set<Mounted>()

/** Monte `ui` dans un <div> attaché au document. */
export async function mount(ui: ReactNode): Promise<Mounted> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => root.render(ui))
  const m: Mounted = {
    container,
    root,
    rerender: async (next) => {
      await act(async () => root.render(next))
    },
    unmount: async () => {
      if (!mounted.has(m)) return
      mounted.delete(m)
      await act(async () => root.unmount())
      container.remove()
    },
  }
  mounted.add(m)
  return m
}

/** Démonte tout ce qui a été monté (à appeler dans afterEach). */
export async function cleanup(): Promise<void> {
  for (const m of [...mounted]) await m.unmount()
}

/** Laisse passer les tâches en attente (micro-tâches, minuteurs à 0) dans act. */
export async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

export async function click(el: Element | null | undefined): Promise<void> {
  if (!el) throw new Error('Élément introuvable pour le clic')
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}

/** Bouton dont le texte commence par `label` (insensible aux espaces autour). */
export function button(root: ParentNode, label: string): HTMLButtonElement | null {
  return [...root.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim().startsWith(label)) ?? null
}

export const buttonLabels = (root: ParentNode): string[] => [...root.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim())

export async function clickButton(root: ParentNode, label: string): Promise<void> {
  const b = button(root, label)
  if (!b) throw new Error(`Bouton « ${label} » introuvable (boutons : ${buttonLabels(root).join(', ')})`)
  await click(b)
}

/** Change la valeur d'un champ contrôlé par React (setter natif + événement). */
export async function typeIn(el: HTMLInputElement | HTMLTextAreaElement | null | undefined, value: string): Promise<void> {
  if (!el) throw new Error('Champ introuvable')
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** Choisit une option d'une liste déroulante (contrôlée par React ou non). */
export async function choose(el: HTMLSelectElement | null | undefined, value: string): Promise<void> {
  if (!el) throw new Error('Liste introuvable')
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

/** Texte visible normalisé (espaces compactés). */
export const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
