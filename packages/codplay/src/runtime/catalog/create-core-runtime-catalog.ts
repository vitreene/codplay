import {
  ImageComponent,
  InputComponent,
  ListComponent,
  LayoutComponent,
  MediaComponent,
  SoundComponent,
  PolygonComponent,
  ForeignContentComponent,
  sanitizeInputAction,
  sanitizeInputInitial,
  sanitizeListInitial,
  sanitizePolygonAction,
  sanitizePolygonInitial,
  sanitizeTagInitial,
  validateImageAction,
  validateImageInitial,
  validateInputAction,
  validateInputInitial,
  validateLayoutInitial,
  validateListInitial,
  validateMediaAction,
  validateSoundAction,
  validateSoundInitial,
  validateMediaInitial,
  validatePolygonAction,
  validatePolygonInitial,
  TagComponent,
  validateTagAction,
  validateTagInitial,
  sanitizeSlotInitial,
  validateSlotAction,
  validateSlotInitial,
  validateSlotPerso,
} from '../components'
import { TextComponent } from '../components/text/text-component'
import { sanitizeTextInitial, validateTextAction, validateTextInitial } from '../components/text/text-validation'
import { correctionIconPartId, selectionIconPartId } from '../components/input'
import {
  RuntimeCapabilityCatalog,
  type RuntimeComponentDefinition,
} from './runtime-capability-catalog'
import { ScrollContainerComponent, validateScrollContainerInitial } from '../components/scroll-container'
import { createMarkupModuleServiceDefinition } from '../capabilities/markup'
import { createListModuleServiceDefinition } from '../capabilities/list'
import { createMediaSyncModuleServiceDefinition } from '../capabilities/media-sync'
import { createReplaceMediaModuleServiceDefinition } from '../capabilities/replace-media'
import { createReplaceSlotModuleServiceDefinition } from '../capabilities/replace-slot'
import { createReplaceTextModuleServiceDefinition } from '../capabilities/replace-text'
import {
  HTML_ATTR_SERVICE,
  HTML_CLASS_NAME_SERVICE,
  HTML_CONTENT_SERVICE,
  HTML_STYLE_SERVICE,
} from '../runner-html/service-definitions'

/** Creates the single built-in catalog used by CodPlay V2 HTML instances. */
export function createCoreRuntimeCatalog(): RuntimeCapabilityCatalog {
  const catalog = new RuntimeCapabilityCatalog()
  catalog.registerService(HTML_ATTR_SERVICE, 'core')
  catalog.registerService(HTML_CLASS_NAME_SERVICE, 'core')
  catalog.registerService(HTML_CONTENT_SERVICE, 'core')
  catalog.registerService(HTML_STYLE_SERVICE, 'core')

  catalog.registerModule({ ...createMarkupModuleServiceDefinition(), origin: 'core' }, 'core')
  catalog.registerModule({ ...createListModuleServiceDefinition(), origin: 'core' }, 'core')
  catalog.registerModule({ ...createMediaSyncModuleServiceDefinition(), origin: 'core' }, 'core')
  catalog.registerModule({ ...createReplaceMediaModuleServiceDefinition(), origin: 'core' }, 'core')
  catalog.registerModule({ ...createReplaceSlotModuleServiceDefinition(), origin: 'core' }, 'core')
  catalog.registerModule({ ...createReplaceTextModuleServiceDefinition(), origin: 'core' }, 'core')

  catalog.registerComponent(coreTagDefinition, 'core')
  catalog.registerComponent(coreTextDefinition, 'core')
  catalog.registerComponent(coreImageDefinition, 'core')
  catalog.registerComponent(coreInputDefinition, 'core')
  catalog.registerComponent(coreLayoutDefinition, 'core')
  catalog.registerComponent(coreMediaDefinition, 'core')
  catalog.registerComponent(coreSoundDefinition, 'core')
  catalog.registerComponent(coreListDefinition, 'core')
  catalog.registerComponent(corePolygonDefinition, 'core')
  catalog.registerComponent(coreSlotDefinition, 'core')
  catalog.registerComponent(coreScrollContainerDefinition, 'core')
  return catalog
}

/** Creates the built-in generic tag component declaration. */
const coreTagDefinition: RuntimeComponentDefinition = {
  type: 'tag',
  component: TagComponent,
  modules: ['replace-text'],
  validateInitial: validateTagInitial,
  validateAction: validateTagAction,
  sanitizeInitial: sanitizeTagInitial,
}

/** Creates the V1-compatible rich HTML text component declaration. */
const coreTextDefinition: RuntimeComponentDefinition = {
  type: 'text',
  component: TextComponent,
  modules: ['replace-text'],
  validateInitial: validateTextInitial,
  validateAction: validateTextAction,
  sanitizeInitial: sanitizeTextInitial,
}

/** Creates the core V2 image declaration under the V1-compatible `img` type. */
const coreImageDefinition: RuntimeComponentDefinition = {
  type: 'img',
  component: ImageComponent,
  modules: ['replace-media'],
  validateInitial: validateImageInitial,
  validateAction: validateImageAction,
}

/** Creates the core V2 quiz input declaration and publishes only icon slots. */
const coreInputDefinition: RuntimeComponentDefinition = {
  type: 'input',
  component: InputComponent,
  modules: ['markup'],
  validateInitial: validateInputInitial,
  validateAction: validateInputAction,
  sanitizeInitial: sanitizeInputInitial,
  sanitizeAction: sanitizeInputAction,
  surfaces: (component) => component instanceof InputComponent ? { input: component } : {},
  mountablePartResolver: (identity) => [
    selectionIconPartId(identity.storyId, resolvePersoId(identity)),
    correctionIconPartId(identity.storyId, resolvePersoId(identity)),
  ],
}

/** Resolves the perso-local portion of the runtime component identity. */
function resolvePersoId(identity: { storyId: string; componentId: string }): string {
  const prefix = `${identity.storyId}:`
  return identity.componentId.startsWith(prefix) ? identity.componentId.slice(prefix.length) : identity.componentId
}

/** Creates the built-in layout component declaration. */
const coreLayoutDefinition: RuntimeComponentDefinition = {
  type: 'layout',
  component: LayoutComponent,
  modules: ['markup'],
  validateInitial: validateLayoutInitial,
  // Layout makes every author part marker in its template available as a target.
  mountableParts: 'all',
}

/** Creates the built-in media component declaration. */
const coreMediaDefinition: RuntimeComponentDefinition = {
  type: 'media',
  component: MediaComponent,
  modules: ['media-sync', 'replace-media'],
  validateInitial: validateMediaInitial,
  validateAction: validateMediaAction,
  surfaces: (component) => component instanceof MediaComponent ? { media: component } : {},
}

/** Creates the built-in sound declaration: no markup, a media surface played by Web Audio. */
const coreSoundDefinition: RuntimeComponentDefinition = {
  type: 'sound',
  component: SoundComponent,
  modules: ['media-sync'],
  runtimeProfile: 'attached',
  validateInitial: validateSoundInitial,
  validateAction: validateSoundAction,
  surfaces: (component) => component instanceof SoundComponent ? { media: component.getSurface() } : {},
}

/** Creates the V2 list host declaration backed by the list capability. */
const coreListDefinition: RuntimeComponentDefinition = {
  type: 'list',
  component: ListComponent,
  modules: ['list'],
  validateInitial: validateListInitial,
  sanitizeInitial: sanitizeListInitial,
}

/** Creates the core V2 polygon declaration projected to SVG nodes by the HTML materializer. */
const corePolygonDefinition: RuntimeComponentDefinition = {
  type: 'polygon',
  component: PolygonComponent,
  modules: [],
  validateInitial: validatePolygonInitial,
  validateAction: validatePolygonAction,
  sanitizeInitial: sanitizePolygonInitial,
  sanitizeAction: sanitizePolygonAction,
}

/** Creates the core scrollport declaration; its progress and observations are HTML sources of the runner. */
const coreScrollContainerDefinition: RuntimeComponentDefinition = {
  type: 'scroll-container',
  component: ScrollContainerComponent,
  modules: [],
  validateInitial: validateScrollContainerInitial,
  sanitizeInitial: sanitizeTagInitial,
}

/** Creates the core opaque foreign-content host declaration. */
const coreSlotDefinition: RuntimeComponentDefinition = {
  type: 'slot',
  component: ForeignContentComponent,
  modules: ['replace-slot'],
  validateInitial: validateSlotInitial,
  validateAction: validateSlotAction,
  validatePerso: validateSlotPerso,
  sanitizeInitial: sanitizeSlotInitial,
  surfaces: (_component, identity, materializer) => {
    if (identity === undefined || materializer?.getForeignContentSurface === undefined) return {}
    return { foreignContent: materializer.getForeignContentSurface(identity.componentId) }
  },
}
