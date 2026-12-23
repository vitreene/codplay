import { createPluginDefinition } from '@codplay/sighty'
import type { SightyPluginMessage, SightyPluginPort } from '@codplay/sighty'
import { ELCE_EVENTS } from '../../../reading/learning-reading-events'
import { SummaryMenuRenderer } from './summary-menu-renderer'
import type {
  SummaryMenuEntry,
  SummaryMenuInlineSegment,
  SummaryMenuModel,
  SummaryMenuMotion,
} from './summary-menu-model'

/** Stable component type registered by the Elcé reader and its export engine. */
export const SUMMARY_MENU_PLUGIN_TYPE = 'elce-summary-menu'

/** Creates the validated Elcé summary-menu plugin definition. */
export function createSummaryMenuPluginDefinition() {
  return createPluginDefinition({
    type: SUMMARY_MENU_PLUGIN_TYPE,
    interface: {
      receives: [
        { name: ELCE_EVENTS.MENU_DRAWER_OPEN },
        { name: ELCE_EVENTS.MENU_DRAWER_CLOSE },
        { name: ELCE_EVENTS.PRESENTATION_MENU },
        { prefix: ELCE_EVENTS.PRESENTATION_MENU_PAGE_PREFIX },
        { prefix: ELCE_EVENTS.PRESENTATION_CHAPTER_TITLE_PREFIX },
        { name: ELCE_EVENTS.PRESENTATION_MENU_ALL_LOCKED },
        { name: ELCE_EVENTS.PRESENTATION_MENU_ALL_AUTHORED },
      ],
      emits: [
        { prefix: ELCE_EVENTS.MENU_PREFIX },
        { prefix: ELCE_EVENTS.PAGE_LINK_PREFIX },
        { name: ELCE_EVENTS.MENU_SUMMARY },
        { name: ELCE_EVENTS.MENU_DRAWER_CLOSE },
      ],
    },
    createPort: (host, initial) => new SummaryMenuPort(host, initial),
    validateInitial: validateSummaryMenuInitial,
  })
}

/** Owns one rendered menu and its provider-facing message listeners. */
class SummaryMenuPort implements SightyPluginPort {
  /** Sighty message listeners attached to this materialized occurrence. */
  private readonly listeners = new Set<(message: SightyPluginMessage) => void>()
  /** Renderer whose DOM is limited to the plugin host. */
  private readonly renderer: SummaryMenuRenderer
  /** Stops the renderer from publishing after this port is destroyed. */
  private destroyed = false

  /** Creates the menu renderer after the plugin host is materialized. */
  public constructor(host: HTMLElement, initial: Readonly<Record<string, unknown>>) {
    validateSummaryMenuInitial(initial)
    this.renderer = new SummaryMenuRenderer(
      host,
      initial,
      {
        menuPrefix: ELCE_EVENTS.MENU_PREFIX,
        pageLinkPrefix: ELCE_EVENTS.PAGE_LINK_PREFIX,
        drawerOpen: ELCE_EVENTS.MENU_DRAWER_OPEN,
        drawerClose: ELCE_EVENTS.MENU_DRAWER_CLOSE,
        summary: ELCE_EVENTS.MENU_SUMMARY,
        presentationMenu: ELCE_EVENTS.PRESENTATION_MENU,
        presentationMenuPagePrefix: ELCE_EVENTS.PRESENTATION_MENU_PAGE_PREFIX,
        presentationChapterTitlePrefix: ELCE_EVENTS.PRESENTATION_CHAPTER_TITLE_PREFIX,
        presentationMenuAllLocked: ELCE_EVENTS.PRESENTATION_MENU_ALL_LOCKED,
        presentationMenuAllAuthored: ELCE_EVENTS.PRESENTATION_MENU_ALL_AUTHORED,
      },
      this.publishIntent,
    )
  }

  /** Applies a scenario message to this menu occurrence. */
  public receive(message: SightyPluginMessage): void {
    if (!this.destroyed) this.renderer.receive(message)
  }

  /** Subscribes one runtime binding to user intents from this occurrence. */
  public onEmit(listener: (message: SightyPluginMessage) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Removes the menu DOM and listeners at the materialized component boundary. */
  public destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.renderer.destroy()
    this.listeners.clear()
  }

  /** Publishes one user intent to every active Sighty binding. */
  private readonly publishIntent = (intent: Readonly<{ name: string }>): void => {
    if (this.destroyed) return
    this.listeners.forEach((listener) => listener(intent))
  }
}

/** Validates the complete serializable model before the plugin can render it. */
function validateSummaryMenuInitial(value: unknown): asserts value is SummaryMenuModel {
  if (!isRecord(value)
    || typeof value.documentId !== 'string'
    || !isInlineSegments(value.title)
    || !isInlineSegments(value.description)
    || typeof value.showSummaryLink !== 'boolean'
    || !Array.isArray(value.entries)
    || !isMotion(value.motion)
    || typeof value.foldChapters !== 'boolean') {
    throw new Error('Les options initiales du Sommaire Elcé sont invalides.')
  }
  value.entries.forEach((entry) => assertEntry(entry))
}

/** Checks a tree entry at the plugin input boundary. */
function assertEntry(value: unknown): asserts value is SummaryMenuEntry {
  if (!isRecord(value) || typeof value.id !== 'string') throw new Error('Une entrée du Sommaire Elcé est invalide.')
  if (value.kind === 'page') {
    if (typeof value.pageId !== 'string' || typeof value.label !== 'string'
      || value.parentChapterId !== null && typeof value.parentChapterId !== 'string') {
      throw new Error('Une page du Sommaire Elcé est invalide.')
    }
    return
  }
  if (value.kind !== 'chapter' || typeof value.label !== 'string'
    || !isInlineSegments(value.heading) || !Array.isArray(value.children)) {
    throw new Error('Un chapitre du Sommaire Elcé est invalide.')
  }
  if (value.target !== undefined
    && (!isRecord(value.target) || typeof value.target.pageId !== 'string' || typeof value.target.label !== 'string')) {
    throw new Error('La cible du chapitre du Sommaire Elcé est invalide.')
  }
  value.children.forEach((entry) => assertEntry(entry))
}

/** Checks safe rich-text segment data at the plugin input boundary. */
function isInlineSegments(value: unknown): value is readonly SummaryMenuInlineSegment[] {
  return Array.isArray(value) && value.every((segment) => isRecord(segment)
    && (segment.kind === 'text' && typeof segment.html === 'string'
      || segment.kind === 'link'
        && typeof segment.pageId === 'string'
        && typeof segment.label === 'string'
        && (segment.presentation === 'text' || segment.presentation === 'button')
        && Array.isArray(segment.marks)
        && segment.marks.every((mark) => typeof mark === 'string')))
}

/** Checks all drawer transition fields before they reach inline styles. */
function isMotion(value: unknown): value is SummaryMenuMotion {
  if (!isRecord(value) || !isRecord(value.open) || !isRecord(value.close)) return false
  return isMotionState(value.open) && isMotionState(value.close)
}

/** Checks a single direction's opacity and horizontal translation values. */
function isMotionState(value: Readonly<Record<string, unknown>>): boolean {
  return isMotionValue(value.opacity, 'number') && isMotionValue(value.translateX, 'string')
}

/** Checks transition values without duplicating their semantic validation. */
function isMotionValue(value: unknown, fromToType: 'number' | 'string'): boolean {
  return isRecord(value)
    && typeof value.from === fromToType
    && typeof value.to === fromToType
    && typeof value.duration === 'number'
    && Number.isFinite(value.duration)
    && value.duration >= 0
    && typeof value.ease === 'string'
}

/** Recognizes plain data records and rejects arrays or host instances. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
