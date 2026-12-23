import type { Handle } from 'remix/component'
import type { Actor } from 'xstate'
import '../../ui/style-tokens.css'
import './app-layout.css'
import type { controllerMachine } from '../controller/controller-machine'
import { EditorActionsFacade } from '../facades/editor-actions-facade'
import { EditorPlayerCommandFacade } from '../commands/editor-player-command-facade'
import { EditorCoordinationBridge } from '../bridges/editor-coordination-bridge'
import { createSceneSelectionHandler } from '../bridges/scene-selection'
import type { EditorScenePersistence } from '../persistence/editor-scene-persistence'
import type { MediaCatalogue } from '../media/media-catalogue'
import { EditorTopBar } from './editor-top-bar'
import { EditorMenuRegion } from './editor-menu-region'
import { SequenceEditorRegion } from './sequence-editor-region'
import { ScenePlayerRegion } from './scene-player-region'
import { DecorEditorRegion } from './decor-editor-region'
import { editedSceneOf } from '../controller/edited-scene'
import { StoryGraphRegion } from '../story-graph/story-graph-region'
import { MIN_TIMELINE_HEIGHT, TimelineHeight } from './timeline-height/timeline-height'

type AppLayoutProps = Readonly<{
  controller: Actor<typeof controllerMachine>
  actions: EditorActionsFacade
  persistence: EditorScenePersistence
  media: MediaCatalogue
}>


/** Composes the Remix page, central actor listeners, player facade, and existing DOM bridges. */
export function AppLayout(handle: Handle<AppLayoutProps>) {
  const { controller, actions, persistence, media } = handle.props
  const playerFacade = new EditorPlayerCommandFacade()
  const coordination = new EditorCoordinationBridge(controller, playerFacade)
  // The layout follows the controller and the history; it reads them when it draws, never copies them.
  const stopController = controller.subscribe(() => void handle.update())
  const stopHistory = actions.subscribeHistory(() => void handle.update())
  const stopPersistence = persistence.subscribe(() => void handle.update())

  const stopTimelineHeight = new TimelineHeight(window.localStorage).start()

  /** Routes escape and history shortcuts to the existing controller/facade boundaries. */
  const onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target
    const isEditable = target instanceof HTMLElement
      && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
    if (event.key === 'Escape') {
      if (isEditable) return
      const snapshot = controller.getSnapshot()
      if (snapshot.matches('creating')) {
        // Consumed: the timeline's Escape (Stop) comes only after what the app cancels.
        event.preventDefault()
        actions.cancelCreation()
        return
      }
      if (snapshot.context.selection.itemIds.length === 0) return
      event.preventDefault()
      actions.clearSelection()
      return
    }
    if (isEditable || !(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z') return

    event.preventDefault()
    event.stopPropagation()
    if (event.shiftKey) actions.redo()
    else actions.undo()
  }
  document.addEventListener('keydown', onKeyDown)

  const onScenePointerDown = createSceneSelectionHandler(controller, actions, coordination)
  document.addEventListener('pointerdown', onScenePointerDown, true)

  handle.signal.addEventListener('abort', () => {
    stopController.unsubscribe()
    stopHistory()
    stopPersistence()
    document.removeEventListener('keydown', onKeyDown)
    document.removeEventListener('pointerdown', onScenePointerDown, true)
    stopTimelineHeight()
    coordination.destroy()
    playerFacade.destroy()
  }, { once: true })

  return () => {
    const snapshot = controller.getSnapshot()
    const history = actions.getHistoryState()
    return <div id="editor-app-layout" className="app-layout">
    <EditorTopBar
      controller={controller}
      actions={actions}
      persistence={persistence}
      media={media}
      scene={snapshot.context.scene}
      history={history}
    />
    <section id="editor-menu-region" className="app-region app-region--menu">
      <EditorMenuRegion
        controller={controller}
        actions={actions}
        persistence={persistence}
        media={media}
        scene={editedSceneOf(snapshot.context)}
        getAuthorTimeMs={() => coordination.getAuthorTimeMs()}
      />
    </section>
    <section
      id="editor-scene-region"
      className={snapshot.matches('graph') ? 'app-region app-region--scene app-region--graph' : 'app-region app-region--scene'}
    >
      <ScenePlayerRegion controller={controller} coordination={coordination} actions={actions} media={media} />
      <StoryGraphRegion controller={controller} actions={actions} scene={snapshot.context.scene} open={snapshot.matches('graph')} />
    </section>
    <section id="editor-decor-region" className="app-region app-region--panel">
      <DecorEditorRegion controller={controller} coordination={coordination} actions={actions} media={media} />
    </section>
    <div
      id="editor-timeline-resizer"
      className="app-timeline-resizer"
      role="separator"
      aria-label="Redimensionner l’éditeur de pistes"
      aria-orientation="horizontal"
      aria-valuemin={MIN_TIMELINE_HEIGHT}
      aria-valuenow={MIN_TIMELINE_HEIGHT}
      tabIndex={-1}
    />
    <section id="editor-timeline-region" className="app-region app-region--timeline">
      <SequenceEditorRegion controller={controller} coordination={coordination} actions={actions} media={media} />
    </section>
    <section id="editor-telco-region" className="app-region app-region--telco" />
    {snapshot.value === 'failed' && snapshot.context.failure !== null && <div id="editor-failure" className="editor-failure" role="alert">
      <div id="editor-failure-panel" className="editor-failure__panel">
        <p id="editor-failure-title" className="editor-failure__title">L’éditeur s’est arrêté</p>
        <p id="editor-failure-command">La commande « {snapshot.context.failure.commandName} » a été refusée :</p>
        <p id="editor-failure-message" className="editor-failure__message">{snapshot.context.failure.message}</p>
        <p id="editor-failure-hint" className="editor-failure__hint">Les modifications déjà enregistrées sont conservées. Rechargez la page pour reprendre.</p>
      </div>
    </div>}
  </div>
  }
}
