import { on, unsafeHTML, type Handle } from 'remix/component'
import type { Actor } from 'xstate'
import type { controllerMachine } from '../../controller/controller-machine'
import type { EditorActionsFacade } from '../../facades/editor-actions-facade'
import { iconSvg } from '../../../ui/icons'
import { storyTabState } from './story-tab-state'

type StoryTabPanelProps = Readonly<{
  controller: Actor<typeof controllerMachine>
  actions: EditorActionsFacade
  hidden: boolean
}>

/**
 * The « Scène » tab of the left menu: the stories of the scene, to open, create and duplicate. It is the direct
 * access to the stories; attaching them to their blocks belongs to the graph view, which one button of this tab opens
 * in place of the scene and closes again.
 */
export function StoryTabPanel(handle: Handle<StoryTabPanelProps>) {
  const { controller, actions } = handle.props

  return () => {
    const snapshot = controller.getSnapshot()
    const { context } = snapshot
    const locked = snapshot.matches('playing') || snapshot.matches('creating') || context.sceneSwitch !== null
    const state = storyTabState(context.scene, context.editedStoryId, locked)
    const graphOpen = snapshot.matches('graph')

    return <div id="editor-menu-panel-stories" className="editor-menu-panel" role="tabpanel" aria-labelledby="editor-menu-tab-stories" hidden={handle.props.hidden}>
      <button
        id="editor-new-story"
        type="button"
        className="editor-menu-primary"
        disabled={!state.available || state.locked}
        mix={on('click', () => actions.setEditedStory(actions.createStory(`Story ${state.rows.length}`)))}
      >
        <span className="editor-menu-primary__icon" aria-hidden="true" innerHTML={unsafeHTML(iconSvg('plus'))} />
        Nouvelle story
      </button>
      <button
        id="editor-story-graph-toggle"
        type="button"
        className="editor-menu-secondary"
        title={graphOpen
          ? 'Revenir à la scène'
          : 'Afficher le graphe des stories à la place de la scène : les blocs et les stories qu’ils montrent'}
        disabled={!state.available || state.locked}
        mix={on('click', () => actions.showStoryGraph(!graphOpen))}
      >
        {graphOpen ? 'Scène' : 'Graphe des stories'}
      </button>
      {!state.available && <p id="editor-story-empty" className="editor-menu-hint">Cette scène n’a pas de stories.</p>}
      <ul id="editor-story-list" className="editor-scene-list editor-story-list" aria-label="Stories">
        {state.rows.map((row) => <li key={row.id} className="editor-story-row">
          <button
            id={`editor-story-option-${row.id}`}
            type="button"
            className={row.edited ? 'editor-scene-option editor-scene-option--current' : 'editor-scene-option'}
            aria-current={row.edited}
            disabled={state.locked}
            mix={on('click', () => actions.setEditedStory(row.id))}
          >
            {row.label}
            {!row.held && <span className="editor-story-row__note">non utilisée</span>}
          </button>
          {!row.isLayout && <button
            id={`editor-story-duplicate-${row.id}`}
            type="button"
            className="editor-story-row__link"
            disabled={state.locked}
            mix={on('click', () => void actions.duplicateStory(row.id))}
          >Dupliquer</button>}
        </li>)}
      </ul>
    </div>
  }
}
