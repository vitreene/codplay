/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { SummaryMenuRenderer } from './summary-menu-renderer'
import type { SummaryMenuEntry, SummaryMenuEventNames, SummaryMenuModel } from './summary-menu-model'

const events: SummaryMenuEventNames = {
  menuPrefix: 'elce:menu:select:',
  pageLinkPrefix: 'elce:page-link:open:',
  drawerOpen: 'elce:menu:drawer:open',
  drawerClose: 'elce:menu:drawer:close',
  summary: 'elce:menu:summary',
  presentationMenu: 'elce:presentation:menu',
  presentationMenuPagePrefix: 'elce:presentation:menu-page:',
  presentationChapterTitlePrefix: 'elce:presentation:chapter-title:',
  presentationMenuAllLocked: 'elce:presentation:menu-all-locked',
  presentationMenuAllAuthored: 'elce:presentation:menu-all-authored',
}

const motion: SummaryMenuModel['motion'] = {
  open: {
    opacity: { from: 0, to: 1, duration: 260, ease: 'outCubic' },
    translateX: { from: '-100%', to: '0%', duration: 260, ease: 'outCubic' },
  },
  close: {
    opacity: { from: 1, to: 0, duration: 260, ease: 'inCubic' },
    translateX: { from: '0%', to: '-100%', duration: 260, ease: 'inCubic' },
  },
}

const referenceMenuStructure = {
  rootClass: 'elce-player-menu-scene',
  drawerId: 'reference-document-menu-drawer-root',
  backdropClass: 'elce-player-menu-backdrop',
  panelId: 'reference-document-menu-panel-root',
  navigationId: 'reference-document-menu-root',
  titleId: 'reference-document-menu-title',
  descriptionId: 'reference-document-menu-description',
  summaryButtonId: 'reference-document-menu-summary-button',
  scrollId: 'reference-document-menu-scroll',
  entriesId: 'reference-document:summary:menu-entries',
  pageRowClass: 'elce-player-menu__page-row',
  chapterClass: 'elce-player-menu__group',
  chapterTitleClass: 'elce-player-menu__group-title',
  nestedListClass: 'elce-player-menu__pages',
} as const

/** Destroys every renderer created by the test-owned fixture. */
const renderers: SummaryMenuRenderer[] = []
afterEach(() => {
  renderers.splice(0).forEach((renderer) => renderer.destroy())
  emittedIntents.splice(0)
  document.body.replaceChildren()
})

describe('Elcé summary menu renderer', () => {
  it('preserves the former menu DOM identity, nesting, and entry presentation', () => {
    const rootPage = pageEntry('page-root', 'Page racine', null)
    const nestedPage = pageEntry('page-nested', 'Page imbriquée', 'chapter-group')
    const entries: readonly SummaryMenuEntry[] = [
      rootPage,
      {
        kind: 'chapter',
        id: 'chapter-group',
        label: 'Chapitre non cliquable',
        heading: [{ kind: 'text', html: 'Chapitre non cliquable' }],
        children: [nestedPage],
      },
    ]
    const renderer = renderMenu({ entries, showSummaryLink: true })
    const host = document.querySelector<HTMLElement>('[data-renderer-host]')!
    const root = host.querySelector<HTMLElement>('.elce-player-menu-scene')!
    const drawer = root.querySelector<HTMLElement>('.elce-player-menu-drawer')!

    expect({
      rootClass: root.className,
      drawerId: drawer.id,
      backdropClass: root.querySelector('.elce-player-menu-backdrop')?.className,
      panelId: root.querySelector('.elce-player-menu-panel aside')?.id,
      navigationId: root.querySelector('nav')?.id,
      titleId: root.querySelector('h2')?.id,
      descriptionId: root.querySelector('p')?.id,
      summaryButtonId: root.querySelector('[data-menu-summary]')?.id,
      scrollId: root.querySelector('.elce-player-menu__scroll')?.id,
      entriesId: root.querySelector('.elce-player-menu__entries')?.id,
      pageRowClass: root.querySelector('[data-page-id="page-root"]')?.closest('li')?.className,
      chapterClass: root.querySelector('.elce-player-menu__group')?.className,
      chapterTitleClass: root.querySelector('.elce-player-menu__group-title')?.className,
      nestedListClass: root.querySelector('.elce-player-menu__group > ol')?.className,
    }).toEqual(referenceMenuStructure)
    expect(drawer.hasAttribute('aria-hidden')).toBe(false)
    expect(drawer.hasAttribute('inert')).toBe(false)
    expect(root.querySelector('#reference-document-menu-close-icon-symbol')).not.toBeNull()
    expect(root.querySelector('.elce-player-menu-close use')?.getAttribute('href'))
      .toBe('#reference-document-menu-close-icon-symbol')
    expect(Array.from(root.querySelectorAll<HTMLElement>('*'))
      .filter((element) => element.children.length > 0)
      .every((element) => element.id.length > 0)).toBe(true)

    renderer.receive({ name: events.presentationMenu, data: { className: { add: 'elce-player-menu-state', remove: 'elce-player-menu-state' } } })
    expect(root.classList.contains('elce-player-menu-state')).toBe(true)
  })

  it('updates one entry from messages without emitting or creating DOM nodes', async () => {
    const renderer = renderMenu({ entries: [pageEntry('page-a', 'Page A', null), pageEntry('page-b', 'Page B', null)] })
    const root = document.querySelector<HTMLElement>('.elce-player-menu-scene')!
    const list = root.querySelector<HTMLOListElement>('.elce-player-menu__entries')!
    const button = root.querySelector<HTMLButtonElement>('[data-page-id="page-b"]')!
    const label = button.firstChild
    const observer = new MutationObserver((records) => records.forEach((record) => {
      if (record.type === 'childList') emittedIntents.push('mutation:childList')
    }))
    observer.observe(list, { childList: true, subtree: true })

    renderer.receive({
      name: `${events.presentationMenuPagePrefix}page-b`,
      data: {
        content: 'Page renommée',
        attr: { 'data-active': 'true', 'data-locked': 'true', 'aria-label': 'Page renommée, verrouillé', 'aria-disabled': 'true', disabled: true },
      },
    })
    renderer.receive({ name: events.drawerClose })
    renderer.receive({ name: events.drawerClose })
    await Promise.resolve()

    expect(button).toMatchObject({ disabled: true })
    expect(button.getAttribute('data-active')).toBe('true')
    expect(button.getAttribute('data-locked')).toBe('true')
    expect(button.textContent).toBe('Page renommée')
    expect(button.firstChild).toBe(label)
    renderer.receive({ name: events.presentationMenuAllLocked })
    expect(button.getAttribute('data-active')).toBe('false')
    expect(button.getAttribute('aria-label')).toBe('Page renommée, verrouillé')
    renderer.receive({ name: events.presentationMenuAllAuthored })
    expect(button.getAttribute('data-locked')).toBe('false')
    expect(button.disabled).toBe(false)
    expect(emittedIntents).toEqual([])
    expect(list.children).toHaveLength(2)
    expect(root.querySelector('.elce-player-menu-drawer')?.getAttribute('data-open')).toBe('false')
    observer.disconnect()
  })

  it('updates a chapter title while retaining its menu row and heading', () => {
    const renderer = renderMenu({
      entries: [{
        kind: 'chapter',
        id: 'chapter-a',
        label: 'Avant',
        heading: [{ kind: 'text', html: 'Avant' }],
        children: [pageEntry('page-a', 'Page A', 'chapter-a')],
      }],
    })
    const root = document.querySelector<HTMLElement>('.elce-player-menu-scene')!
    const row = root.querySelector<HTMLElement>('.elce-player-menu__group')!
    const heading = row.querySelector<HTMLHeadingElement>('.elce-player-menu__group-title')!

    renderer.receive({
      name: `${events.presentationChapterTitlePrefix}chapter-a`,
      data: { content: 'Après' },
    })

    expect(root.querySelector('.elce-player-menu__group')).toBe(row)
    expect(row.querySelector('.elce-player-menu__group-title')).toBe(heading)
    expect(heading.textContent).toBe('Après')
  })

  it('closes on user selection, close controls, summary routing, and Escape', () => {
    const renderer = renderMenu({ entries: [pageEntry('page-a', 'Page A', null)], showSummaryLink: true })
    const root = document.querySelector<HTMLElement>('.elce-player-menu-scene')!
    const drawer = root.querySelector<HTMLElement>('.elce-player-menu-drawer')!
    const clickHost = (selector: string) => root.querySelector<HTMLElement>(selector)?.click()

    renderer.receive({ name: events.drawerOpen })
    expect(drawer.dataset.open).toBe('true')
    clickHost('[data-page-id="page-a"]')
    expect(drawer.dataset.open).toBe('false')
    expect(emittedIntents).toEqual([`${events.menuPrefix}page-a`])

    renderer.receive({ name: events.drawerOpen })
    clickHost('.elce-player-menu-close')
    expect(emittedIntents.at(-1)).toBe(events.drawerClose)

    renderer.receive({ name: events.drawerOpen })
    root.querySelector<HTMLElement>('[data-menu-summary]')?.click()
    expect(emittedIntents.at(-1)).toBe(events.summary)

    renderer.receive({ name: events.drawerOpen })
    drawer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(drawer.dataset.open).toBe('false')
    expect(emittedIntents.at(-1)).toBe(events.drawerClose)
  })

  it('folds each chapter independently while its title keeps the existing page route', () => {
    const entries: readonly SummaryMenuEntry[] = [
      chapterEntry('chapter-a', 'Chapitre A', 'page-a', [pageEntry('page-b', 'Page B', 'chapter-a')]),
      chapterEntry('chapter-b', 'Chapitre B', 'page-c', [pageEntry('page-d', 'Page D', 'chapter-b')]),
    ]
    const renderer = renderMenu({ entries, foldChapters: true })
    const root = document.querySelector<HTMLElement>('.elce-player-menu-scene')!
    const disclosures = Array.from(root.querySelectorAll<HTMLDetailsElement>('.elce-player-menu__chapter-disclosure'))
    const first = disclosures[0]!
    const second = disclosures[1]!
    const firstToggle = first.querySelector<HTMLElement>('summary')!

    expect(first.open).toBe(false)
    expect(second.open).toBe(false)
    expect(firstToggle.getAttribute('aria-label')).toBe('Afficher ou masquer le contenu de Chapitre A')
    expect(second.querySelector('summary')?.getAttribute('aria-label'))
      .toBe('Afficher ou masquer le contenu de Chapitre B')
    firstToggle.click()
    expect(first.open).toBe(true)
    expect(second.open).toBe(false)
    firstToggle.click()
    expect(first.open).toBe(false)
    expect(emittedIntents).toEqual([])

    const chapterButton = root.querySelector<HTMLButtonElement>('.elce-player-menu__chapter-button[data-page-id="page-a"]')!
    const pageButton = root.querySelector<HTMLButtonElement>('.elce-player-menu__page-button[data-page-id="page-b"]')!
    chapterButton.click()
    expect(emittedIntents).toEqual([`${events.menuPrefix}page-a`])
    expect(first.open).toBe(true)
    expect(second.open).toBe(false)

    renderer.receive({
      name: `${events.presentationMenuPagePrefix}page-a`,
      data: {
        attr: { 'data-active': 'true', 'data-locked': 'true', 'aria-label': 'Page A renommée, verrouillé', 'aria-disabled': 'true', disabled: true },
      },
    })
    expect(chapterButton.textContent).toBe('Chapitre A')
    expect(chapterButton.getAttribute('aria-label')).toBe('Chapitre A, verrouillé')

    renderer.receive({
      name: `${events.presentationMenuPagePrefix}page-b`,
      data: {
        content: 'Page B renommée',
        attr: { 'data-active': 'false', 'data-locked': 'true', 'aria-disabled': 'true', disabled: true },
      },
    })
    expect(pageButton.textContent).toBe('Page B renommée')
    expect(pageButton.getAttribute('aria-label')).toBe('Page B renommée, verrouillé')

    renderer.receive({
      name: `${events.presentationChapterTitlePrefix}chapter-a`,
      data: { content: 'Chapitre A renommé' },
    })
    expect(chapterButton.textContent).toBe('Chapitre A renommé')
    expect(chapterButton.getAttribute('aria-label')).toBe('Chapitre A renommé, verrouillé')
  })

  it('opens the nested chapter path containing the active page', () => {
    const renderer = renderMenu({
      entries: [
        chapterEntry('chapter-parent', 'Parent', 'page-a', [
          chapterEntry('chapter-child', 'Enfant', 'page-c', [pageEntry('page-d', 'Page D', 'chapter-child')]),
        ]),
        chapterEntry('chapter-other', 'Autre', 'page-e', [pageEntry('page-f', 'Page F', 'chapter-other')]),
      ],
      foldChapters: true,
    })
    const root = document.querySelector<HTMLElement>('.elce-player-menu-scene')!
    const disclosures = Array.from(root.querySelectorAll<HTMLDetailsElement>('.elce-player-menu__chapter-disclosure'))
    const parent = disclosures[0]!
    const child = disclosures[1]!
    const other = disclosures[2]!

    expect(disclosures.every((disclosure) => !disclosure.open)).toBe(true)
    renderer.receive({
      name: `${events.presentationMenuPagePrefix}page-d`,
      data: { attr: { 'data-active': 'true', 'data-locked': 'false', 'aria-disabled': 'false' } },
    })

    expect(parent.open).toBe(true)
    expect(child.open).toBe(true)
    expect(other.open).toBe(false)
  })

  it('updates every chapter button when nested chapters share a route', () => {
    const renderer = renderMenu({
      entries: [chapterEntry('chapter-parent', 'Parent', 'page-a', [
        chapterEntry('chapter-child', 'Enfant', 'page-a', [pageEntry('page-b', 'Page B', 'chapter-child')]),
      ])],
      foldChapters: true,
    })
    const root = document.querySelector<HTMLElement>('.elce-player-menu-scene')!
    const parentButton = root.querySelector<HTMLButtonElement>('[data-page-id="page-a"][data-menu-entry-kind="chapter"]')!
    const childButton = root.querySelectorAll<HTMLButtonElement>('[data-page-id="page-a"][data-menu-entry-kind="chapter"]')[1]!

    renderer.receive({
      name: `${events.presentationMenuPagePrefix}page-a`,
      data: { attr: { 'data-active': 'false', 'data-locked': 'true', 'aria-disabled': 'true', disabled: true } },
    })
    expect(parentButton.getAttribute('aria-label')).toBe('Parent, verrouillé')
    expect(childButton.getAttribute('aria-label')).toBe('Enfant, verrouillé')

    renderer.receive({ name: events.presentationMenuAllAuthored })
    expect(parentButton.getAttribute('aria-label')).toBe('Parent')
    expect(childButton.getAttribute('aria-label')).toBe('Enfant')
  })

  it('reconciles five of 1500 page entries and retains every other node and the icon', async () => {
    const entries = Array.from({ length: 1500 }, (_value, index) => pageEntry(`page-${index}`, `Page ${index}`, null))
    const renderer = renderMenu({ entries })
    const root = document.querySelector<HTMLElement>('.elce-player-menu-scene')!
    const before = Array.from(root.querySelectorAll<HTMLButtonElement>('.elce-player-menu__page-button'))
    const icon = root.querySelector('.elce-player-menu-close svg')
    const list = root.querySelector<HTMLOListElement>('.elce-player-menu__entries')!
    const mutatedButtons = new Set<string>()
    const observer = new MutationObserver((records) => records.forEach((record) => {
      const target = record.target instanceof Element ? record.target.closest('button[data-menu-entry]') : null
      if (target instanceof HTMLButtonElement) mutatedButtons.add(target.id)
    }))
    observer.observe(list, { attributes: true, childList: true, characterData: true, subtree: true })
    const updated = entries.map((entry, index) => index < 5 && entry.kind === 'page'
      ? { ...entry, label: `Page mise à jour ${index}` }
      : entry)
    renderer.setModel({ ...model({ entries }), entries: updated })
    await Promise.resolve()
    observer.disconnect()

    expect(mutatedButtons).toEqual(new Set(before.slice(0, 5).map((button) => button.id)))
    expect(Array.from(root.querySelectorAll<HTMLButtonElement>('.elce-player-menu__page-button'))
      .every((button, index) => button === before[index])).toBe(true)
    expect(root.querySelector('.elce-player-menu-close svg')).toBe(icon)
    expect(list.children).toHaveLength(1500)
  })

  it('rejects motion with an unknown easing before applying a replacement model', () => {
    const renderer = renderMenu({ entries: [pageEntry('page-a', 'Page A', null)] })
    const invalidMotion = {
      ...motion,
      open: { ...motion.open, opacity: { ...motion.open.opacity, ease: 'spring' } },
    }

    expect(() => renderer.setModel({ ...model({ entries: [pageEntry('page-a', 'Page A', null)] }), motion: invalidMotion }))
      .toThrow('Accélération de tiroir inconnue : spring')
  })
})

/** Creates and retains one renderer mounted in a test-owned host. */
function renderMenu(options: Readonly<{
  entries: readonly SummaryMenuEntry[]
  showSummaryLink?: boolean
  foldChapters?: boolean
}>): SummaryMenuRenderer {
  const host = document.createElement('div')
  host.dataset.rendererHost = 'true'
  document.body.append(host)
  const renderer = new SummaryMenuRenderer(host, model(options), events, (intent) => emittedIntents.push(intent.name))
  renderers.push(renderer)
  return renderer
}

const emittedIntents: string[] = []

/** Creates the serializable model fixture independently of any Elcé document. */
function model(options: Readonly<{
  entries: readonly SummaryMenuEntry[]
  showSummaryLink?: boolean
  foldChapters?: boolean
}>): SummaryMenuModel {
  return {
    documentId: 'reference-document',
    title: [{ kind: 'text', html: 'Parcours auteur' }],
    description: [{ kind: 'text', html: 'Choisissez une page.' }],
    showSummaryLink: options.showSummaryLink ?? false,
    entries: options.entries,
    motion,
    foldChapters: options.foldChapters ?? false,
  }
}

/** Creates a model entry with its current root or parent-chapter reference. */
function pageEntry(id: string, label: string, parentChapterId: string | null): SummaryMenuEntry {
  return { kind: 'page', id, pageId: id, label, parentChapterId }
}

/** Creates a test-owned chapter row with its independent page target and children. */
function chapterEntry(
  id: string,
  label: string,
  pageId: string,
  children: readonly SummaryMenuEntry[],
): SummaryMenuEntry {
  return {
    kind: 'chapter',
    id,
    label,
    heading: [{ kind: 'text', html: label }],
    target: { pageId, label },
    children,
  }
}
