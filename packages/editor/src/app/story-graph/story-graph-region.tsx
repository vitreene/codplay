import { on, unsafeHTML, type Handle } from 'remix/component'
import { StoryGraphView } from '@codplay/story-graph'
import type { Actor } from 'xstate'
import type { controllerMachine } from '../controller/controller-machine'
import type { EditorActionsFacade } from '../facades/editor-actions-facade'
import type { EditorScene } from '../commands/types'
import { iconSvg } from '../../ui/icons'
import { canAttachStory } from '../../story-model/story-commands'
import { storyGraphOf } from './story-graph-data'

type StoryGraphRegionProps = Readonly<{
  controller: Actor<typeof controllerMachine>
  actions: EditorActionsFacade
  /** The document and the view the layout last read: a change of either draws the region again. */
  scene: EditorScene | null
  open: boolean
}>

/**
 * The graph of the stories, which replaces the scene in the central region while it is open. A click on a story opens
 * it in the scene, the close icon gives the scene back; the links a block makes are written through the facade (a link the
 * document would refuse is not sent: a refused command stops the editor), and the graph is drawn again from the
 * document.
 */
export function StoryGraphRegion(handle: Handle<StoryGraphRegionProps>) {
  return () => {
    const { actions, scene, open } = handle.props
    if (!open || scene === null) return null
    return <div id="editor-story-graph" className="editor-story-graph" role="region" aria-label="Graphe des stories">
      <button
        id="editor-story-graph-close"
        className="editor-story-graph__close"
        type="button"
        title="Fermer le graphe et revenir à la scène"
        aria-label="Fermer le graphe"
        mix={on('click', () => actions.showStoryGraph(false))}
      >
        <span className="editor-story-graph__close-icon" aria-hidden="true" innerHTML={unsafeHTML(iconSvg('x'))} />
      </button>
      <div id="editor-story-graph-body" className="editor-story-graph__body">
        <StoryGraphView
          graph={storyGraphOf(scene)}
          onOpen={(storyId) => {
            actions.setEditedStory(storyId)
            actions.showStoryGraph(false)
          }}
          onAttach={(blockId, storyId) => {
            if (canAttachStory(scene, blockId, storyId)) actions.attachStory(blockId, storyId)
          }}
          onDetach={(blockId) => actions.detachStory(blockId)}
        />
      </div>
    </div>
  }
}
