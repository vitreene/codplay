import type { Handle } from 'remix/component'
import { IconButton } from '../../../ui/bricks'
import type { EditorActionsFacade } from '../../facades/editor-actions-facade'
import type { authoringToolsState } from './decor-inspector-state'

type AuthoringToolsProps = Readonly<{
  state: ReturnType<typeof authoringToolsState>
  actions: EditorActionsFacade
}>

/** Zone/Block authoring toolbar shown above the inspector panels. */
export function AuthoringTools(handle: Handle<AuthoringToolsProps>) {
  return () => {
    const { state, actions } = handle.props
    return <div
      id="editor-authoring-tools"
      className="editor-menu-actions editor-authoring-tools"
      role="group"
      aria-label="Outils d’édition"
      hidden={!state.visible}
    >
      <IconButton id="editor-authoring-zone" label="Mode Zone" icon="grid" pressed={state.mode === 'zone'}
        disabled={state.disabled} onPress={() => actions.setAuthoringMode('zone')} />
      <IconButton id="editor-authoring-block" label="Mode Bloc" icon="square" pressed={state.mode === 'block'}
        disabled={state.disabled} onPress={() => actions.setAuthoringMode('block')} />
      {state.offsetTool !== null && <IconButton id="editor-block-offset" label="Décalage" icon="offset"
        pressed={state.offsetTool.pressed} disabled={state.disabled} onPress={() => actions.toggleOffsetGesture()} />}
      {state.zonesHiddenInBlockMode !== null && <IconButton
        id="editor-block-toggle-zone-visibility"
        label={state.zonesHiddenInBlockMode ? 'Afficher les zones' : 'Masquer les zones'}
        icon="eye-off"
        pressed={state.zonesHiddenInBlockMode}
        disabled={state.disabled}
        onPress={() => actions.toggleZonesInBlockMode()}
      />}
    </div>
  }
}
