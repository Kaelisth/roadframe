/** Restore the previous driving state before the next user input. The native
 * 'close' event can arrive a frame after Esc, clearing an already held throttle
 * when the simulation resumes. Observe just the modal's open attribute. */
export function bindDrivingDialog(
  dialog: HTMLDialogElement,
  signal: AbortSignal,
  togglePause: () => void,
  onDismiss?: () => void,
) {
  let resume = false
  const observer = new MutationObserver(() => {
    if (dialog.open) return
    // Cross-origin frames can retain focus on the hidden close button.
    const active = document.activeElement
    if (active instanceof HTMLElement && dialog.contains(active)) active.blur()
    onDismiss?.()
    if (resume) {
      resume = false
      togglePause()
    }
  })
  observer.observe(dialog, { attributes: true, attributeFilter: ['open'] })
  signal.addEventListener('abort', () => observer.disconnect(), { once: true })
  return (paused: boolean) => {
    if (dialog.open) return
    dialog.showModal()
    resume = !paused
    if (resume) togglePause()
  }
}
