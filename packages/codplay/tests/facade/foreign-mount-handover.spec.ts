/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'

import { CodPlay, type CodPlayInstance } from '../../src'
import type { SceneDoc } from '../../src/scene/types'

/**
 * Contrat de transfert d'une occurrence enfant entre deux hôtes.
 *
 * Le propriétaire des occurrences (Sighty) remplace une scène en cours de
 * lecture sans recréer les autres : une occurrence enfant doit pouvoir quitter
 * son slot, survivre à la destruction de son hôte, puis être montée dans le slot
 * d'une autre instance, avec les mêmes racines DOM et la même position de
 * lecture.
 */

/** Adresse logique d'un slot de la scène layout. */
function hostAddress(instanceId: string, persoId: string) {
  return { instanceId, storyId: 'main', persoId } as const
}

/** Déclare une scène layout dont chaque identifiant donné est un slot monté dans `@root`. */
function createLayoutScene(slotIds: readonly string[]): SceneDoc<string> {
  return {
    id: 'handover-layout-scene',
    stories: {
      main: {
        id: 'main',
        persos: slotIds.map((id) => ({ id, name: id, type: 'slot', initial: { move: '@root' } })),
        eventimes: [],
      },
    },
    listen: [],
    eventimes: [],
    tracks: {},
  }
}

/** Déclare une scène enfant autonome de 1 000 ms, qui affiche `content`. */
function createChildScene(content: string): SceneDoc<string> {
  return {
    id: `handover-child-scene-${content}`,
    stories: {
      main: {
        id: 'main',
        persos: [{
          id: 'child-content',
          type: 'tag',
          initial: { tag: 'article', move: '@root', content },
        }],
        eventimes: [],
      },
    },
    listen: [],
    eventimes: [{ name: 'sequence:end', startAt: 1_000 }],
    tracks: {},
  }
}

/** Crée une instance layout dans `root`, sans rien y monter. */
function createLayout(codplay: CodPlay, instanceId: string, root: HTMLElement, slotIds: readonly string[]): CodPlayInstance {
  const build = codplay.build({ scene: createLayoutScene(slotIds) })
  if (!build.ok) throw new Error('La scène layout ne compile pas.')
  return codplay.instances.create({
    instanceId,
    compiledScene: build.compiledScene,
    functions: build.functions,
    root,
  })
}

/** Crée une instance enfant sans racine fournie : CodPlay lui garde un conteneur détaché. */
function createChild(codplay: CodPlay, instanceId: string, content: string): CodPlayInstance {
  const build = codplay.build({ scene: createChildScene(content) })
  if (!build.ok) throw new Error('La scène enfant ne compile pas.')
  return codplay.instances.create({
    instanceId,
    compiledScene: build.compiledScene,
    functions: build.functions,
  })
}

/** Retourne l'élément `article` rendu par la scène enfant montée sous `host`. */
function articleIn(host: Element): HTMLElement {
  const article = host.querySelector('article')
  if (!(article instanceof HTMLElement)) throw new Error('La racine enfant est absente de son hôte.')
  return article
}

describe('CodPlay : transfert d\'une occurrence enfant entre hôtes', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
  })

  it.each([
    ['la nouvelle est créée avant la destruction de l\'ancienne', 'create-first'],
    ['l\'ancienne est détruite avant la création de la nouvelle', 'destroy-first'],
  ] as const)('garde les enfants intacts quand la scène layout est remplacée dans la même racine : %s', async (_label, order) => {
    codplay = new CodPlay({ pauseOnDocumentHidden: false })
    const root = document.createElement('main')
    document.body.append(root)
    const slots = ['left-host', 'right-host']

    createLayout(codplay, 'layout-a', root, slots)
    const left = createChild(codplay, 'child-left', 'left')
    const right = createChild(codplay, 'child-right', 'right')
    codplay.instances.mount({ host: hostAddress('layout-a', 'left-host'), childInstanceId: 'child-left' })
    codplay.instances.mount({ host: hostAddress('layout-a', 'right-host'), childInstanceId: 'child-right' })
    await left.telco.seek(400)
    await right.telco.seek(700)

    const leftArticle = articleIn(root)

    // Remplacement de la scène layout dans la même racine, dans l'un ou l'autre ordre.
    if (order === 'create-first') {
      createLayout(codplay, 'layout-b', root, slots)
      codplay.instances.destroy('layout-a')
    } else {
      codplay.instances.destroy('layout-a')
      expect(root.querySelector('article')).toBeNull()
      createLayout(codplay, 'layout-b', root, slots)
    }
    codplay.instances.mount({ host: hostAddress('layout-b', 'left-host'), childInstanceId: 'child-left' })
    codplay.instances.mount({ host: hostAddress('layout-b', 'right-host'), childInstanceId: 'child-right' })

    expect(codplay.instances.get('child-left')).toBe(left)
    expect(codplay.instances.get('child-right')).toBe(right)
    expect(articleIn(root)).toBe(leftArticle)
    expect(root.querySelectorAll('article')).toHaveLength(2)
    expect(left.telco.getProgress().timelineMs).toBe(400)
    expect(right.telco.getProgress().timelineMs).toBe(700)
  })

  it('remplace une occurrence enfant par une autre à la même adresse de slot', () => {
    codplay = new CodPlay({ pauseOnDocumentHidden: false })
    const root = document.createElement('main')
    document.body.append(root)
    const layout = createLayout(codplay, 'layout-a', root, ['body-host'])
    createChild(codplay, 'child-old', 'old')
    const host = hostAddress('layout-a', 'body-host')

    const oldMount = codplay.instances.mount({ host, childInstanceId: 'child-old' })
    expect(articleIn(root).textContent).toBe('old')

    const next = createChild(codplay, 'child-new', 'new')
    oldMount.detach()
    codplay.instances.destroy('child-old')
    codplay.instances.mount({ host, childInstanceId: 'child-new' })

    expect(root.querySelectorAll('article')).toHaveLength(1)
    expect(articleIn(root).textContent).toBe('new')
    expect(codplay.instances.get('child-old')).toBeUndefined()
    expect(codplay.instances.get('child-new')).toBe(next)
    expect(codplay.instances.get('layout-a')).toBe(layout)
  })

  it('déplace une occurrence détachée vers un slot d\'une autre instance vivante', async () => {
    codplay = new CodPlay({ pauseOnDocumentHidden: false })
    const firstRoot = document.createElement('main')
    const secondRoot = document.createElement('aside')
    document.body.append(firstRoot, secondRoot)
    createLayout(codplay, 'layout-a', firstRoot, ['body-host'])
    createLayout(codplay, 'layout-b', secondRoot, ['body-host'])
    const child = createChild(codplay, 'child-1', 'moved')

    const firstMount = codplay.instances.mount({ host: hostAddress('layout-a', 'body-host'), childInstanceId: 'child-1' })
    await child.telco.seek(250)
    const article = articleIn(firstRoot)

    firstMount.detach()
    expect(firstRoot.querySelector('article')).toBeNull()
    codplay.instances.mount({ host: hostAddress('layout-b', 'body-host'), childInstanceId: 'child-1' })

    expect(articleIn(secondRoot)).toBe(article)
    expect(firstRoot.querySelector('article')).toBeNull()
    expect(codplay.instances.get('child-1')).toBe(child)
    expect(child.telco.getProgress().timelineMs).toBe(250)
  })
})
