import { on, type Handle } from 'remix/component'
import { StoryGraphView } from '@codplay/story-graph'
import type { Actor } from 'xstate'
import type { controllerMachine } from '../controller/controller-machine'
import type { EditorActionsFacade } from '../facades/editor-actions-facade'
import type { EditorScene } from '../commands/types'
import { storyGraphOf } from './story-graph-data'

type StoryGraphRegionProps = Readonly<{
  controller: Actor<typeof controllerMachine>
  actions: EditorActionsFacade
  /** The document and the view the layout last read: a change of either draws the region again. */
  scene: EditorScene | null
  open: boolean
}>

/**
 * The graph of the stories, which replaces the scene in the central region while it is open. It reads the document
 * and changes nothing in it: a click on a story opens it in the scene, the button gives the scene back.
 */
export function StoryGraphRegion(handle: Handle<StoryGraphRegionProps>) {
  return () => {
    const { actions, scene, open } = handle.props
    if (!open || scene === null) return null
    return <div id="editor-story-graph" className="editor-story-graph" role="region" aria-label="Graphe des stories">
      <header id="editor-story-graph-bar" className="editor-story-graph__bar">
        <button
          id="editor-story-graph-back"
          className="editor-story-graph__back"
          type="button"
          title="Fermer le graphe et revenir à la scène"
          mix={on('click', () => actions.showStoryGraph(false))}
        >Retour à la scène</button>
        <p id="editor-story-graph-hint" className="editor-story-graph__hint">
          Chaque lien relie un bloc à la story qu’il montre. Cliquer sur une story l’ouvre dans la scène.
        </p>
      </header>
      <div id="editor-story-graph-body" className="editor-story-graph__body">
        <StoryGraphView
          graph={storyGraphOf(scene)}
          onOpen={(storyId) => {
            actions.setEditedStory(storyId)
            actions.showStoryGraph(false)
          }}
        />
      </div>
    </div>
  }
}
