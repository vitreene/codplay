import type { HtmlSourceAdapterFactory } from 'codplay/runtime/runner-html'
import { readViewportExpansionConfiguration } from '../../builders/scene-functions/viewport-expansion'

/** Sends keyboard activation from the focused viewport media to its owning story. */
export const createViewportExpansionKeyboardSource: HtmlSourceAdapterFactory = (context) => {
  const bindings = Object.values(context.compiledScene.scene.stories).flatMap((story) => {
    const configuration = readViewportExpansionConfiguration(story.state ?? {})
    return configuration?.contentIds.map((persoId) => ({
      persoKey: `${story.id}:${persoId}`,
      storyId: story.id,
      persoId,
      eventName: configuration.keyboardToggleEvent,
    })) ?? []
  })
  let ownerDocument: Document | undefined

  /** Activates a focused media and suppresses the browser default for that key. */
  const onKeyDown = (event: KeyboardEvent): void => {
    if (context.getLifecycleState() !== 'playing' || event.defaultPrevented
      || (event.code !== 'Enter' && event.code !== 'Space')
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const focused = ownerDocument?.activeElement
    if (!focused || event.target !== focused) return
    const binding = bindings.find(({ persoKey }) => context.resolvePersoElement(persoKey) === focused)
    if (binding === undefined) return

    event.preventDefault()
    if (event.repeat) return
    const { storyId, persoId, eventName } = binding
    /** Reports errors through the HTML host's diagnostic channel. */
    const reportFailure = (message: string): void => context.reportDiagnostic({
      severity: 'error',
      code: 'RUNTIME_EMIT_FAILED',
      message,
      details: { refs: { storyId, persoId } },
    })
    void context.commands.emit({
      name: eventName,
      storyId,
      visibility: 'story',
      applyAtMs: context.getCurrentTimeMs(),
      data: { contentPersoId: persoId },
      context: { source: 'dom', userEvent: 'keydown', persoId },
    }).then((result) => {
      if (!result.ok || result.issues.length > 0) {
        reportFailure(result.issues.map((issue) => issue.message).join(' ') || `Événement refusé : ${eventName}`)
      }
    }, (error: unknown) => reportFailure(String(error)))
  }

  return {
    attach: () => {
      ownerDocument = bindings.map(({ persoKey }) => context.resolvePersoElement(persoKey)?.ownerDocument).find(Boolean)
      ownerDocument?.addEventListener('keydown', onKeyDown)
    },
    destroy: () => {
      ownerDocument?.removeEventListener('keydown', onKeyDown)
      ownerDocument = undefined
    },
  }
}
