import { summaryMenuCloseIcon } from './summary-menu-icons'
import { SummaryMenuDrawer } from './summary-menu-drawer'
import type {
  SummaryMenuEntry,
  SummaryMenuEventNames,
  SummaryMenuInlineSegment,
  SummaryMenuIntent,
  SummaryMenuMessage,
  SummaryMenuModel,
} from './summary-menu-model'

/** Renders the Elcé menu DOM and adapts its existing presentation messages. */
export class SummaryMenuRenderer {
  /** Materialized Sighty host whose interior belongs to this renderer. */
  private readonly host: HTMLElement
  /** Publishes user intents into the provider-owned Sighty port. */
  private readonly emit: (intent: SummaryMenuIntent) => void
  /** Existing Elcé message vocabulary supplied at the provider boundary. */
  private readonly events: SummaryMenuEventNames
  /** Stable menu root preserving the former scene's root identity. */
  private readonly root: HTMLDivElement
  /** Drawer visual controller shared with the existing focus binder. */
  private readonly drawer: SummaryMenuDrawer
  /** The scrollable ordered entry list. */
  private readonly entriesList: HTMLOListElement
  /** The menu title node, when the model has a non-empty title. */
  private title: HTMLHeadingElement | undefined
  /** The menu description node, when the model has a non-empty description. */
  private description: HTMLParagraphElement | undefined
  /** Optional root-summary route button. */
  private summaryButton: HTMLButtonElement | undefined
  /** The currently applied serializable model. */
  private model: SummaryMenuModel
  /** Stable entry rows indexed by authored scenario entry id. */
  private readonly entryRows = new Map<string, HTMLLIElement>()
  /** Entry kind remembered to replace a row only when its semantic type changes. */
  private readonly entryKinds = new Map<string, SummaryMenuEntry['kind']>()
  /** Existing menu controls indexed by their page route. */
  private readonly pageButtons = new Map<string, Set<HTMLButtonElement>>()
  /** Handles user clicks without creating a listener for each authored entry. */
  private readonly handleClick = (event: MouseEvent): void => this.onClick(event)
  /** Handles Escape as the existing drawer-close user action. */
  private readonly handleKeydown = (event: KeyboardEvent): void => this.onKeydown(event)
  /** Prevents event handlers from surviving the plugin occurrence. */
  private destroyed = false

  /** Creates the menu once and installs delegated user input handlers. */
  public constructor(
    host: HTMLElement,
    model: SummaryMenuModel,
    events: SummaryMenuEventNames,
    emit: (intent: SummaryMenuIntent) => void,
  ) {
    this.host = host
    this.model = { ...model, title: [], description: [], showSummaryLink: false, entries: [] }
    this.events = events
    this.emit = emit
    const document = host.ownerDocument
    const documentId = model.documentId
    this.root = document.createElement('div')
    this.root.id = `${documentId}:summary:menu-root`
    this.root.className = 'elce-player-menu-scene'

    const drawerElement = document.createElement('div')
    drawerElement.id = `${documentId}-menu-drawer-root`
    drawerElement.className = 'elce-player-menu-drawer'
    drawerElement.dataset.open = 'false'

    const backdropHost = document.createElement('div')
    backdropHost.id = `${documentId}-menu-backdrop-host`
    backdropHost.className = 'elce-player-menu-backdrop-host'
    const backdrop = document.createElement('button')
    backdrop.id = `${documentId}-menu-backdrop`
    backdrop.className = 'elce-player-menu-backdrop'
    backdrop.type = 'button'
    backdrop.tabIndex = -1
    backdrop.setAttribute('aria-label', 'Fermer le sommaire')
    backdropHost.append(backdrop)

    const panelHost = document.createElement('div')
    panelHost.id = `${documentId}-menu-panel-host`
    panelHost.className = 'elce-player-menu-panel'
    const panel = document.createElement('aside')
    panel.id = `${documentId}-menu-panel-root`
    panel.className = 'elce-player-menu-panel'
    const close = document.createElement('button')
    close.id = `${documentId}-menu-close`
    close.className = 'elce-player-menu-close'
    close.type = 'button'
    close.setAttribute('aria-label', 'Fermer le sommaire')
    close.append(summaryMenuCloseIcon(document, documentId))

    const nav = document.createElement('nav')
    nav.id = `${documentId}-menu-root`
    nav.className = 'elce-player-menu'
    nav.setAttribute('aria-label', 'Chapitres et pages du document')
    const scroll = document.createElement('div')
    scroll.id = `${documentId}-menu-scroll`
    scroll.className = 'elce-player-menu__scroll'
    this.entriesList = document.createElement('ol')
    this.entriesList.id = `${documentId}:summary:menu-entries`
    this.entriesList.className = 'elce-player-menu__entries'
    scroll.append(this.entriesList)
    nav.append(scroll)
    panel.append(close, nav)
    panelHost.append(panel)
    drawerElement.append(backdropHost, panelHost)
    this.root.append(drawerElement)
    host.replaceChildren(this.root)
    this.drawer = new SummaryMenuDrawer(drawerElement, panelHost, model.motion)
    host.addEventListener('click', this.handleClick)
    drawerElement.addEventListener('keydown', this.handleKeydown)
    this.setModel(model)
  }

  /** Reconciles model content by stable ids while retaining unchanged entry nodes. */
  public setModel(model: SummaryMenuModel): void {
    if (this.destroyed) return
    const previous = this.model
    this.model = model
    this.drawer.setMotion(model.motion)
    this.setInlineContent('title', previous.title, model.title)
    this.setInlineContent('description', previous.description, model.description)
    this.reconcileSummaryButton(model.showSummaryLink)
    this.reconcileEntries(this.entriesList, model.entries)
    this.pruneEntryMaps(model.entries)
    this.indexPageButtons()
  }

  /** Applies a message sent through the existing Elcé presentation circuit. */
  public receive(message: SummaryMenuMessage): void {
    if (this.destroyed) return
    if (message.name === this.events.drawerOpen) {
      this.drawer.setOpen(true)
      return
    }
    if (message.name === this.events.drawerClose) {
      this.drawer.setOpen(false)
      return
    }
    if (message.name === this.events.presentationMenu) {
      this.applyClassPatch(message.data)
      return
    }
    if (message.name.startsWith(this.events.presentationMenuPagePrefix)) {
      this.applyPageAttributes(
        message.name.slice(this.events.presentationMenuPagePrefix.length),
        message.data,
      )
      return
    }
    if (message.name.startsWith(this.events.presentationChapterTitlePrefix)) {
      this.applyChapterTitle(message.name.slice(this.events.presentationChapterTitlePrefix.length), message.data)
      return
    }
    if (message.name === this.events.presentationMenuAllLocked) {
      this.pageButtons.forEach((buttons, pageId) => buttons.forEach((button) => {
        this.applyAttributes(button, {
          'data-page-id': pageId,
          'data-active': 'false',
          'data-locked': 'true',
          'aria-disabled': 'true',
          disabled: true,
        })
        this.updateEntryAccessibleName(button)
      }))
      return
    }
    if (message.name === this.events.presentationMenuAllAuthored) {
      this.pageButtons.forEach((buttons, pageId) => buttons.forEach((button) => {
        this.applyAttributes(button, {
          'data-page-id': pageId,
          'data-active': 'false',
          'data-locked': 'false',
          'aria-disabled': 'false',
          disabled: false,
        })
        this.updateEntryAccessibleName(button)
      }))
    }
  }

  /** Removes delegated listeners and clears references held by this occurrence. */
  public destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.host.removeEventListener('click', this.handleClick)
    this.drawerElement().removeEventListener('keydown', this.handleKeydown)
    this.entryRows.clear()
    this.entryKinds.clear()
    this.pageButtons.clear()
  }

  /** Updates only the requested rich-text block when its segment data changed. */
  private setInlineContent(
    field: 'title' | 'description',
    previous: readonly SummaryMenuInlineSegment[],
    next: readonly SummaryMenuInlineSegment[],
  ): void {
    if (JSON.stringify(previous) === JSON.stringify(next)) return
    const document = this.host.ownerDocument
    const nodeId = field === 'title' ? `${this.model.documentId}-menu-title` : `${this.model.documentId}-menu-description`
    const node = field === 'title' ? this.title : this.description
    const hasContent = next.some((segment) => segment.kind === 'link' || segment.html.length > 0)
    if (!hasContent) {
      node?.remove()
      if (field === 'title') this.title = undefined
      else this.description = undefined
      return
    }
    const target = node ?? (field === 'title'
      ? document.createElement('h2')
      : document.createElement('p'))
    target.id = nodeId
    target.className = field === 'title' ? 'elce-player-menu__title' : 'elce-player-menu__description'
    this.appendInlineSegments(target, next, nodeId)
    if (node === undefined) {
      const nav = this.root.querySelector<HTMLElement>('.elce-player-menu')
      if (nav === null) throw new Error('La navigation du menu Elcé est absente.')
      const scroll = nav.querySelector<HTMLElement>('.elce-player-menu__scroll')
      if (scroll === null) throw new Error('Le défilement du menu Elcé est absent.')
      nav.insertBefore(target, scroll)
      if (field === 'title') this.title = target as HTMLHeadingElement
      else this.description = target as HTMLParagraphElement
    }
  }

  /** Reconciles the optional root-summary button without rebuilding the menu. */
  private reconcileSummaryButton(show: boolean): void {
    if (show && this.summaryButton === undefined) {
      const button = this.host.ownerDocument.createElement('button')
      button.id = `${this.model.documentId}-menu-summary-button`
      button.type = 'button'
      button.className = 'elce-player-menu__chapter-button'
      button.dataset.menuSummary = 'true'
      button.textContent = 'Sommaire'
      const nav = this.root.querySelector<HTMLElement>('.elce-player-menu')
      const scroll = nav?.querySelector<HTMLElement>('.elce-player-menu__scroll')
      if (nav === null || nav === undefined || scroll === null || scroll === undefined) {
        throw new Error('Le menu Elcé ne peut pas placer le lien Sommaire.')
      }
      nav.insertBefore(button, scroll)
      this.summaryButton = button
      return
    }
    if (!show && this.summaryButton !== undefined) {
      this.summaryButton.remove()
      this.summaryButton = undefined
    }
  }

  /** Reconciles one ordered tree while moving only entries whose position changed. */
  private reconcileEntries(list: HTMLOListElement, entries: readonly SummaryMenuEntry[]): void {
    const desired = entries.map((entry) => this.reconcileEntry(entry))
    desired.forEach((row, index) => {
      const current = list.children.item(index)
      if (current !== row) list.insertBefore(row, current)
    })
    while (list.children.length > desired.length) list.lastElementChild?.remove()
  }

  /** Removes entries no longer present in a replacement model from route indexes. */
  private pruneEntryMaps(entries: readonly SummaryMenuEntry[]): void {
    const entryIds = new Set<string>()
    const pageIds = new Set<string>()
    const visit = (entry: SummaryMenuEntry): void => {
      entryIds.add(entry.id)
      if (entry.kind === 'page') pageIds.add(entry.pageId)
      if (entry.kind === 'chapter') {
        if (entry.target !== undefined) pageIds.add(entry.target.pageId)
        entry.children.forEach(visit)
      }
    }
    entries.forEach(visit)
    this.entryRows.forEach((_row, id) => {
      if (!entryIds.has(id)) {
        this.entryRows.delete(id)
        this.entryKinds.delete(id)
      }
    })
    this.pageButtons.forEach((_button, pageId) => {
      if (!pageIds.has(pageId)) this.pageButtons.delete(pageId)
    })
  }

  /** Updates one page or chapter row and preserves it when its kind is unchanged. */
  private reconcileEntry(entry: SummaryMenuEntry): HTMLLIElement {
    let row = this.entryRows.get(entry.id)
    if (row === undefined || this.entryKinds.get(entry.id) !== entry.kind) {
      row = this.host.ownerDocument.createElement('li')
      this.entryRows.set(entry.id, row)
      this.entryKinds.set(entry.id, entry.kind)
    }
    const rowId = entry.kind === 'page'
      ? `${this.model.documentId}:summary:menu-row-${entry.id}`
      : `${this.model.documentId}:summary:menu-chapter-${entry.id}`
    if (row.id !== rowId) row.id = rowId
    const rowClassName = entry.kind === 'page'
      ? 'elce-player-menu__page-row'
      : this.model.foldChapters && entry.children.length > 0
        ? 'elce-player-menu__group elce-player-menu__group--foldable'
        : 'elce-player-menu__group'
    if (row.className !== rowClassName) row.className = rowClassName
    if (entry.kind === 'page') {
      const chapterId = entry.parentChapterId ?? ''
      if (row.dataset.chapterId !== chapterId) row.dataset.chapterId = chapterId
      this.reconcilePageButton(row, entry.id, entry.pageId, entry.label, false)
      return row
    }
    row.removeAttribute('data-chapter-id')
    this.reconcileChapterHeading(row, entry)
    const childListId = `${this.model.documentId}:summary:menu-chapter-pages-${entry.id}`
    const disclosureId = `${this.model.documentId}:summary:menu-chapter-disclosure-${entry.id}`
    const existingDisclosure = row.querySelector<HTMLDetailsElement>(`:scope > details#${this.escapeId(disclosureId)}`)
    const existingList = row.querySelector<HTMLOListElement>(`:scope > ol#${this.escapeId(childListId)}`)
      ?? existingDisclosure?.querySelector<HTMLOListElement>(`:scope > ol#${this.escapeId(childListId)}`)
    if (entry.children.length === 0) {
      existingDisclosure?.remove()
      existingList?.remove()
      return row
    }
    const childList = existingList ?? this.host.ownerDocument.createElement('ol')
    childList.id = childListId
    childList.className = 'elce-player-menu__pages'
    if (this.model.foldChapters) {
      const disclosure = this.ensureChapterDisclosure(row, entry, disclosureId, childListId)
      disclosure.append(childList)
      this.reconcileEntries(childList, entry.children)
      return row
    }
    if (existingDisclosure !== null) {
      row.append(childList)
      existingDisclosure.remove()
    } else if (childList.parentElement !== row) {
      row.append(childList)
    }
    this.reconcileEntries(childList, entry.children)
    return row
  }

  /** Reuses the native disclosure control while keeping the chapter link separate. */
  private ensureChapterDisclosure(
    row: HTMLLIElement,
    entry: Extract<SummaryMenuEntry, { kind: 'chapter' }>,
    disclosureId: string,
    childListId: string,
  ): HTMLDetailsElement {
    const document = this.host.ownerDocument
    let disclosure = row.querySelector<HTMLDetailsElement>(`:scope > details#${this.escapeId(disclosureId)}`)
    if (disclosure === null) {
      disclosure = document.createElement('details')
      disclosure.id = disclosureId
      disclosure.className = 'elce-player-menu__chapter-disclosure'
      row.append(disclosure)
    }
    const toggleId = `${this.model.documentId}:summary:menu-chapter-toggle-${entry.id}`
    const toggle = disclosure.querySelector<HTMLElement>(':scope > summary') ?? document.createElement('summary')
    if (toggle.id !== toggleId) toggle.id = toggleId
    if (toggle.className !== 'elce-player-menu__chapter-toggle') toggle.className = 'elce-player-menu__chapter-toggle'
    const label = `Afficher ou masquer le contenu de ${entry.label}`
    if (toggle.getAttribute('aria-label') !== label) toggle.setAttribute('aria-label', label)
    if (toggle.getAttribute('aria-controls') !== childListId) toggle.setAttribute('aria-controls', childListId)
    if (toggle.parentElement !== disclosure || disclosure.firstElementChild !== toggle) disclosure.prepend(toggle)
    return disclosure
  }

  /** Keeps one chapter title as plain rich text or its existing navigation button. */
  private reconcileChapterHeading(row: HTMLLIElement, entry: Extract<SummaryMenuEntry, { kind: 'chapter' }>): void {
    const document = this.host.ownerDocument
    const headingId = `${this.model.documentId}:summary:menu-chapter-heading-${entry.id}`
    let heading = row.querySelector<HTMLHeadingElement>(`#${this.escapeId(headingId)}`)
    if (heading === null) {
      heading = document.createElement('h2')
      heading.id = headingId
      heading.className = 'elce-player-menu__group-title'
      row.insertBefore(heading, row.firstChild)
    }
    if (entry.target === undefined) {
      const key = JSON.stringify(entry.heading)
      if (heading.dataset.contentKey !== key) {
        heading.dataset.contentKey = key
        this.appendInlineSegments(heading, entry.heading, headingId)
      }
      this.removePageButton(entry.id)
      return
    }
    heading.removeAttribute('data-content-key')
    const button = this.reconcilePageButton(heading, entry.id, entry.target.pageId, entry.target.label, true)
      if (heading.firstElementChild !== button || heading.childElementCount !== 1 || heading.childNodes.length !== 1) {
        heading.replaceChildren(button)
      }
  }

  /** Creates or updates a stable menu button and its page route registration. */
  private reconcilePageButton(
    parent: HTMLElement,
    entryId: string,
    pageId: string,
    label: string,
    chapter: boolean,
  ): HTMLButtonElement {
    const buttonId = `${this.model.documentId}:summary:menu-button-${entryId}`
    const existing = parent.querySelector<HTMLButtonElement>(`:scope > button#${this.escapeId(buttonId)}`)
    const button = existing ?? this.host.ownerDocument.createElement('button')
    if (button.id !== buttonId) button.id = buttonId
    if (button.type !== 'button') button.type = 'button'
    const className = chapter ? 'elce-player-menu__chapter-button' : 'elce-player-menu__page-button'
    if (button.className !== className) button.className = className
    if (button.dataset.pageId !== pageId) button.dataset.pageId = pageId
    if (button.dataset.menuEntryKind !== (chapter ? 'chapter' : 'page')) button.dataset.menuEntryKind = chapter ? 'chapter' : 'page'
    if (button.dataset.menuEntry !== 'true') button.dataset.menuEntry = 'true'
    if (button.getAttribute('data-active') === null) button.setAttribute('data-active', 'false')
    if (button.getAttribute('data-locked') === null) button.setAttribute('data-locked', 'false')
    if (button.getAttribute('aria-disabled') === null) button.setAttribute('aria-disabled', 'false')
    this.updateButtonLabel(button, label)
    if (button.parentElement !== parent) parent.append(button)
    const routeButtons = this.pageButtons.get(pageId) ?? new Set<HTMLButtonElement>()
    routeButtons.add(button)
    this.pageButtons.set(pageId, routeButtons)
    return button
  }

  /** Removes an obsolete route mapping when a chapter becomes non-clickable. */
  private removePageButton(entryId: string): void {
    const buttonId = `${this.model.documentId}:summary:menu-button-${entryId}`
    const button = this.root.querySelector<HTMLButtonElement>(`#${this.escapeId(buttonId)}`)
    if (button === null) return
    const pageId = button.dataset.pageId
    if (pageId !== undefined) this.pageButtons.get(pageId)?.delete(button)
    button.remove()
  }

  /** Rebuilds the route index so every button sharing a page keeps its own label. */
  private indexPageButtons(): void {
    this.pageButtons.clear()
    this.root.querySelectorAll<HTMLButtonElement>('button[data-menu-entry="true"][data-page-id]').forEach((button) => {
      const pageId = button.dataset.pageId
      if (pageId === undefined) return
      const routeButtons = this.pageButtons.get(pageId) ?? new Set<HTMLButtonElement>()
      routeButtons.add(button)
      this.pageButtons.set(pageId, routeButtons)
    })
  }

  /** Keeps each route control's accessible name attached to its own label and lock. */
  private updateEntryAccessibleName(button: HTMLButtonElement): void {
    const label = button.dataset.menuEntryLabel ?? button.textContent ?? ''
    const accessibleName = button.dataset.locked === 'true' ? `${label}, verrouillé` : label
    if (button.getAttribute('aria-label') !== accessibleName) button.setAttribute('aria-label', accessibleName)
  }

  /** Updates a route button label without replacing its existing text node. */
  private updateButtonLabel(button: HTMLButtonElement, label: string): void {
    if (button.dataset.menuEntryLabel !== label) button.dataset.menuEntryLabel = label
    if (button.textContent !== label) {
      if (button.childNodes.length === 1 && button.firstChild?.nodeType === 3) {
        button.firstChild.nodeValue = label
      } else {
        button.textContent = label
      }
    }
    this.updateEntryAccessibleName(button)
  }

  /** Adds only text, page links, and the strong/em/br nodes allowed by inlineSegments. */
  private appendInlineSegments(
    target: HTMLElement,
    segments: readonly SummaryMenuInlineSegment[],
    idPrefix: string,
  ): void {
    target.replaceChildren()
    segments.forEach((segment, index) => {
      if (segment.kind === 'text') {
        const template = this.host.ownerDocument.createElement('template')
        template.innerHTML = segment.html
        this.copySafeInlineNodes(template.content, target, `${idPrefix}-segment-${index}`)
        return
      }
      const link = segment.presentation === 'button'
        ? this.host.ownerDocument.createElement('button')
        : this.host.ownerDocument.createElement('a')
      link.id = `${idPrefix}-segment-${index}-link`
      if (link.tagName === 'BUTTON') (link as HTMLButtonElement).type = 'button'
      if (link.tagName === 'A') (link as HTMLAnchorElement).href = '#'
      link.className = [
        'elce-inline-link',
        `elce-inline-link--${segment.presentation}`,
        ...(segment.marks.includes('bold') ? ['elce-inline-link--bold'] : []),
        ...(segment.marks.includes('italic') ? ['elce-inline-link--italic'] : []),
      ].join(' ')
      link.dataset.pageId = segment.pageId
      link.setAttribute('aria-label', segment.label)
      link.textContent = segment.label
      target.append(link)
    })
  }

  /** Copies only permitted inline elements from already escaped segment HTML. */
  private copySafeInlineNodes(source: DocumentFragment, target: HTMLElement, idPrefix: string): void {
    Array.from(source.childNodes).forEach((node, index) => {
      const safeNode = this.copySafeInlineNode(node, `${idPrefix}-${index}`)
      if (safeNode !== null) target.append(safeNode)
    })
  }

  /** Converts one parsed node to text, strong, emphasis, or line break markup. */
  private copySafeInlineNode(node: Node, id: string): Node | null {
    const document = this.host.ownerDocument
    if (node.nodeType === document.TEXT_NODE) return document.createTextNode(node.textContent ?? '')
    if (node.nodeType !== document.ELEMENT_NODE) return null
    const source = node as Element
    const tag = source.tagName.toLocaleLowerCase('en-US')
    if (tag === 'br') {
      const lineBreak = document.createElement('br')
      lineBreak.id = id
      return lineBreak
    }
    if (tag !== 'strong' && tag !== 'em') return document.createTextNode(source.textContent ?? '')
    const element = document.createElement(tag)
    element.id = id
    Array.from(source.childNodes).forEach((child, index) => {
      const safeChild = this.copySafeInlineNode(child, `${id}-${index}`)
      if (safeChild !== null) element.append(safeChild)
    })
    return element
  }

  /** Applies the class patch emitted by the existing presentation action. */
  private applyClassPatch(data: unknown): void {
    if (!isRecord(data) || !isRecord(data.className)) return
    const patch = data.className
    if (typeof patch.remove === 'string') this.root.classList.remove(patch.remove)
    if (typeof patch.add === 'string') this.root.classList.add(patch.add)
  }

  /** Applies an existing per-page `attr` projection to only its menu button. */
  private applyPageAttributes(pageId: string, data: unknown): void {
    if (!isRecord(data)) return
    const buttons = this.pageButtons.get(pageId)
    if (buttons === undefined) return
    const active = isRecord(data.attr) && data.attr['data-active'] === 'true'
    const attributes = isRecord(data.attr)
      ? Object.fromEntries(Object.entries(data.attr).filter(([name]) => name !== 'aria-label'))
      : {}
    buttons.forEach((button) => {
      const wasActive = button.getAttribute('data-active') === 'true'
      this.applyAttributes(button, attributes)
      if (active && !wasActive) this.expandChapterPath(button)
      if (button.dataset.menuEntryKind === 'page' && typeof data.content === 'string') {
        this.updateButtonLabel(button, data.content)
        return
      }
      this.updateEntryAccessibleName(button)
    })
  }

  /** Opens every chapter disclosure needed to reveal one active menu route. */
  private expandChapterPath(button: HTMLButtonElement): void {
    if (button.dataset.menuEntryKind === 'chapter') {
      const row = button.closest<HTMLLIElement>('.elce-player-menu__group')
      const ownDisclosure = row?.querySelector<HTMLDetailsElement>(':scope > details.elce-player-menu__chapter-disclosure')
      if (ownDisclosure !== null && ownDisclosure !== undefined) ownDisclosure.open = true
    }
    let disclosure = button.closest<HTMLDetailsElement>('.elce-player-menu__chapter-disclosure')
    while (disclosure !== null) {
      disclosure.open = true
      disclosure = disclosure.parentElement?.closest<HTMLDetailsElement>('.elce-player-menu__chapter-disclosure') ?? null
    }
  }

  /** Updates one non-clickable chapter heading without replacing its menu row. */
  private applyChapterTitle(chapterId: string, data: unknown): void {
    if (!isRecord(data) || typeof data.content !== 'string') return
    const row = this.entryRows.get(chapterId)
    const heading = row?.querySelector<HTMLHeadingElement>('.elce-player-menu__group-title')
    if (heading === undefined || heading === null) return
    const button = heading.querySelector<HTMLButtonElement>('button[data-menu-entry="true"]')
    if (button !== null) {
      this.updateButtonLabel(button, data.content)
      return
    }
    if (heading.textContent === data.content) return
    if (heading.childNodes.length === 1 && heading.firstChild?.nodeType === 3) {
      heading.firstChild.nodeValue = data.content
      return
    }
    heading.replaceChildren(this.host.ownerDocument.createTextNode(data.content))
  }

  /** Writes only attributes whose value differs from their current DOM value. */
  private applyAttributes(button: HTMLButtonElement, attrs: Readonly<Record<string, unknown>>): void {
    Object.entries(attrs).forEach(([name, value]) => {
      if (name === 'disabled') {
        if (typeof value === 'boolean' && button.disabled !== value) button.disabled = value
        return
      }
      if (typeof value !== 'string' || button.getAttribute(name) === value) return
      button.setAttribute(name, value)
    })
  }

  /** Routes user gestures through the existing page and drawer event names. */
  private onClick(event: MouseEvent): void {
    const ElementConstructor = this.host.ownerDocument.defaultView?.Element
    if (ElementConstructor === undefined || !(event.target instanceof ElementConstructor)) return
    const target = event.target
    const close = target.closest<HTMLElement>('.elce-player-menu-close, .elce-player-menu-backdrop')
    if (close !== null && this.root.contains(close)) {
      this.closeFromUser(this.events.drawerClose)
      return
    }
    const summary = target.closest<HTMLElement>('[data-menu-summary="true"]')
    if (summary !== null && this.root.contains(summary)) {
      this.closeFromUser(this.events.summary)
      return
    }
    const link = target.closest<HTMLElement>('.elce-inline-link[data-page-id]')
    if (link !== null && this.root.contains(link)) {
      if (link.tagName === 'A') event.preventDefault()
      const pageId = link.dataset.pageId
      if (pageId !== undefined) this.emit({ name: `${this.events.pageLinkPrefix}${pageId}` })
      return
    }
    const entryButton = target.closest<HTMLButtonElement>('button[data-menu-entry="true"]')
    if (entryButton === null || !this.root.contains(entryButton) || entryButton.disabled) return
    const pageId = entryButton.dataset.pageId
    if (pageId !== undefined) {
      this.expandChapterPath(entryButton)
      this.closeFromUser(`${this.events.menuPrefix}${pageId}`)
    }
  }

  /** Closes immediately for a user action, then publishes its existing intent. */
  private closeFromUser(name: string): void {
    this.drawer.setOpen(false)
    this.emit({ name })
  }

  /** Publishes only Escape gestures; focus and ARIA remain owned by the player binder. */
  private onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return
    event.preventDefault()
    this.closeFromUser(this.events.drawerClose)
  }

  /** Resolves the drawer element through the stable root contract. */
  private drawerElement(): HTMLElement {
    const drawer = this.root.querySelector<HTMLElement>('.elce-player-menu-drawer')
    if (drawer === null) throw new Error('Le tiroir du menu Elcé est absent.')
    return drawer
  }

  /** Escapes generated ids before using them in a scoped CSS selector. */
  private escapeId(id: string): string {
    return this.host.ownerDocument.defaultView?.CSS?.escape(id) ?? id.replaceAll(':', '\\:')
  }
}

/** Recognizes plain message data without accepting host objects or arrays. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
