import { on, unsafeHTML, type Handle } from 'remix/component'
import type { Actor } from 'xstate'
import type { EditorScene } from '../commands/types'
import type { controllerMachine } from '../controller/controller-machine'
import type { EditorActionsFacade } from '../facades/editor-actions-facade'
import type { EditorScenePersistence } from '../persistence/editor-scene-persistence'
import { MENU_TABS, type MenuTabId } from '../config/menu-tabs'
import { MediaBin } from '../media/media-bin'
import type { MediaCatalogue } from '../media/media-catalogue'
import { Tile, TabStrip } from '../../ui/bricks'
import { iconSvg } from '../../ui/icons'
import { creationMenuState, filterScenes, sceneMenuState } from './menu-state'
import { StoryTabPanel } from './story-tab/story-tab-panel'
import { STORY_BLOCK_GEOMETRY } from '../../story-model/constants'

type EditorMenuRegionProps = Readonly<{
  controller: Actor<typeof controllerMachine>
  actions: EditorActionsFacade
  persistence: EditorScenePersistence
  /** Imported media, listed under the creation tools. */
  media: MediaCatalogue
  scene: EditorScene | null
  /** Reads the author playhead, where a new item is born. */
  getAuthorTimeMs: () => number
}>

const defaultItemGeometry = {
  translate: { x: 20, y: 18 },
  width: 60,
  height: 18,
}

/** Renders the left menu: the stories, the scene list, the creation of elements, and the media bin. */
export function EditorMenuRegion(handle: Handle<EditorMenuRegionProps>) {
  const { controller, actions, persistence, media, getAuthorTimeMs } = handle.props
  let tab: MenuTabId = MENU_TABS[0].id
  let sceneQuery = ''
  // What the list last scrolled to show: the current scene, with the tab and the filter that decide what is listed.
  let revealedKey = ''

  /** Scrolls the scene list so that the current scene is in view, once per scene, tab and filter. */
  const revealCurrentScene = (): void => {
    const { scene } = handle.props
    const key = `${scene?.id ?? ''}|${tab}|${sceneQuery}`
    const list = document.getElementById('editor-scene-list')
    const row = scene === null ? null : document.getElementById(`editor-scene-option-${scene.id}`)
    // A hidden panel loses its scroll: coming back to the tab reveals the scene again.
    if (tab !== 'scene') revealedKey = ''
    if (key === revealedKey || tab !== 'scene' || list === null || row === null) return
    revealedKey = key
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight
  }

  // The list changes height while the page settles (timeline, window): the current scene is revealed again.
  let listObserver: ResizeObserver | null = null
  const observeSceneList = (): void => {
    const list = document.getElementById('editor-scene-list')
    if (listObserver !== null || list === null || typeof ResizeObserver === 'undefined') return
    listObserver = new ResizeObserver(() => {
      revealedKey = ''
      revealCurrentScene()
    })
    listObserver.observe(list)
    handle.signal.addEventListener('abort', () => listObserver?.disconnect(), { once: true })
  }

  return () => {
    const { scene } = handle.props
    const snapshot = controller.getSnapshot()
    const catalogue = sceneMenuState(scene, snapshot, persistence)
    const creation = creationMenuState(scene, snapshot)
    const shownScenes = filterScenes(catalogue.scenes, sceneQuery)

    handle.queueTask(() => {
      observeSceneList()
      revealCurrentScene()
    })

    const createItem = (type: 'bloc' | 'text' | 'story'): void => {
      if (scene === null || creation.placementMode === null || !creation.canCreate) return
      // A story block is born over the whole scene, like an item of its own: the author reduces or moves it.
      if (type === 'story') {
        actions.createItem({ type, geometry: STORY_BLOCK_GEOMETRY, introTimeMs: getAuthorTimeMs() })
        return
      }
      if (type === 'bloc') {
        actions.beginItemCreation('bloc', creation.placementMode)
        return
      }
      if (creation.placementMode === 'fine-grid' && !creation.createsInCapsule) {
        if (creation.selectedRootZone !== undefined) actions.createItem({ type, geometry: {}, introTimeMs: getAuthorTimeMs(), zoneId: creation.selectedRootZone.id })
        return
      }
      actions.createItem({ type, geometry: defaultItemGeometry, introTimeMs: getAuthorTimeMs() })
    }

    const createCapsule = (): void => {
      if (creation.placementMode === null || !creation.canCreate) return
      actions.beginItemCreation('capsule', creation.placementMode)
    }

    return <div id={handle.id} className="app-demo-content">
      <TabStrip
        tabs={MENU_TABS}
        active={tab}
        label="Menu gauche"
        className="editor-menu-tabs"
        tabIdPrefix="editor-menu-tab"
        panelIdPrefix="editor-menu-panel"
        onSelect={(next) => {
          tab = next as MenuTabId
          void handle.update()
        }}
      />

      <StoryTabPanel controller={controller} actions={actions} hidden={tab !== 'stories'} />

      <div id="editor-menu-panel-scene" className="editor-menu-panel editor-menu-panel--list" role="tabpanel" aria-labelledby="editor-menu-tab-scene" hidden={tab !== 'scene'}>
        <button
          id="editor-create-scene"
          type="button"
          className="editor-menu-primary"
          disabled={catalogue.switching}
          mix={on('click', () => actions.createScene())}
        >
          <span className="editor-menu-primary__icon" aria-hidden="true" innerHTML={unsafeHTML(iconSvg('plus'))} />
          Nouvelle scène
        </button>
        <div className="editor-search">
          <label className="ui-visually-hidden" for="editor-scene-search">Rechercher une scène</label>
          <span className="editor-search__icon" aria-hidden="true" innerHTML={unsafeHTML(iconSvg('search'))} />
          <input
            id="editor-scene-search"
            className="editor-search__field"
            type="text"
            placeholder="Rechercher"
            value={sceneQuery}
            mix={on<HTMLInputElement, 'input'>('input', (event) => {
              sceneQuery = event.currentTarget.value
              void handle.update()
            })}
          />
        </div>
        <ul id="editor-scene-list" className="editor-scene-list" aria-label="Scènes">
          {shownScenes.map((savedScene) => <li key={savedScene.id}>
            <button
              id={`editor-scene-option-${savedScene.id}`}
              type="button"
              className={savedScene.id === scene?.id ? 'editor-scene-option editor-scene-option--current' : 'editor-scene-option'}
              title={savedScene.title}
              aria-current={savedScene.id === scene?.id}
              disabled={catalogue.listDisabled}
              // The document changes only once the chosen scene is loaded: until then, and when the
              // choice is refused, the current scene stays the highlighted one.
              mix={on('click', () => actions.selectScene(savedScene.id, persistence))}
            >{savedScene.title}</button>
          </li>)}
        </ul>
        {shownScenes.length === 0 && <p id="editor-scene-empty" className="editor-menu-hint">{catalogue.scenes.length === 0 ? 'Aucune scène' : 'Aucun résultat'}</p>}
      </div>

      <div id="editor-menu-panel-create" className="editor-menu-panel" role="tabpanel" aria-labelledby="editor-menu-tab-create" hidden={tab !== 'create'}>
        <section id="editor-creation" className="editor-menu-section">
          <h3 id="editor-creation-title" className="ui-section-title">Éléments</h3>
          <div id="editor-item-actions" className="editor-menu-tiles ui-tile-grid" role="group" aria-label="Créer un élément">
            <Tile id="editor-create-block" label="Bloc" icon="block" title={creation.createDisabledReason ?? 'Créer un bloc'}
              disabled={!creation.canCreate} onPress={() => createItem('bloc')} />
            <Tile id="editor-create-text" label="Texte" icon="type" title={creation.createTextDisabledReason ?? 'Créer un texte'}
              disabled={!creation.canCreateText} onPress={() => createItem('text')} />
            <Tile id="editor-create-capsule" label="Capsule" icon="capsule" title={creation.createDisabledReason ?? 'Tracer une capsule'}
              disabled={!creation.canCreate} onPress={createCapsule} />
            <Tile id="editor-create-story" label="Story" icon="story" title={creation.createDisabledReason ?? 'Créer un bloc story'}
              disabled={!creation.canCreate || snapshot.context.scene?.stories === undefined} onPress={() => createItem('story')} />
          </div>
        </section>
      </div>

      {/* Always mounted: the bin keeps its scope and its drag source when another tab is shown. */}
      <div id="editor-menu-panel-bin" className="editor-menu-panel" role="tabpanel" aria-labelledby="editor-menu-tab-bin" hidden={tab !== 'bin'}>
        <MediaBin catalogue={media} sceneId={scene?.id ?? null} />
      </div>
    </div>
  }
}
