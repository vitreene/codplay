/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'remix/component/test'
import { jsx } from 'remix/component/jsx-runtime'
import { createActor } from 'xstate'
import { resolve } from 'node:path'
import { createSqliteDatabase } from 'remix/data-table/sqlite'
import { loadMigrations } from 'remix/data-table/migrations/node'
import { controllerMachine } from '../../../src/app/controller/controller-machine'
import { createScenePlayerBridge } from '../../../src/app/bridges/scene-player-bridge'
import { EditorCoordinationBridge } from '../../../src/app/bridges/editor-coordination-bridge'
import { EditorPlayerCommandFacade } from '../../../src/app/commands/editor-player-command-facade'
import { EditorActionsFacade } from '../../../src/app/facades/editor-actions-facade'
import { EditorMenuRegion } from '../../../src/app/layout/editor-menu-region'
import { EditorTopBar } from '../../../src/app/layout/editor-top-bar'
import { EditorScenePersistence } from '../../../src/app/persistence/editor-scene-persistence'
import { MediaCatalogue } from '../../../src/app/media/media-catalogue'
import type { EditorScene } from '../../../src/app/commands/types'
import { createEditorSceneApiRouter } from '../../../src/server/projects/editor-scene-api-router'
import { SqliteEditorScenePersistence } from '../../../src/server/projects/sqlite/sqlite-editor-scene-persistence'

/** Creates independent catalogue documents for the real menu and SQLite path. */
function sceneFixture(id: string, title: string): EditorScene {
  return {
    id,
    meta: { title, durationMs: 2_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [],
    contents: {},
    decors: { root: { id: 'root', style: { color: 'black' } } },
    rootDecorId: 'root',
    zones: {},
    markerTracks: {},
  }
}

describe('scene catalogue switching', () => {
  let database: ReturnType<typeof createSqliteDatabase>
  let repository: SqliteEditorScenePersistence
  let persistence: EditorScenePersistence
  let actor: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let view: ReturnType<typeof render>
  let stopController: () => void
  let stopPersistence: () => void
  let interceptRequest: ((request: Request) => Promise<void>) | undefined
  const requests: string[] = []

  beforeEach(async () => {
    database = createSqliteDatabase({ filename: ':memory:', foreignKeys: true })
    await database.migrate(await loadMigrations(resolve('src/server/projects/sqlite/migrations')))
    repository = new SqliteEditorScenePersistence(database)
    await repository.saveScene(sceneFixture('alpha', 'Alpha'), null)
    await repository.saveScene(sceneFixture('beta', 'Beta'), null)
    const router = createEditorSceneApiRouter(repository)
    requests.length = 0
    interceptRequest = undefined
    // Browser-relative requests need a transport boundary in jsdom; every response uses the real API and SQLite.
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = new Request(new URL(String(input), 'http://editor.test'), init)
      requests.push(`${request.method} ${new URL(request.url).pathname}`)
      await interceptRequest?.(request)
      return router.fetch(request)
    })

    actor = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(actor)
    persistence = new EditorScenePersistence()
    const initialScene = await persistence.open()
    persistence.attach(actor)
    actions.loadScene(initialScene!)
    view = render(menu())
    const subscription = actor.subscribe(() => view.root.render(menu()))
    stopController = () => subscription.unsubscribe()
    stopPersistence = persistence.subscribe(() => view.root.render(menu()))
  })

  afterEach(async () => {
    await persistence.flush()
    stopController()
    stopPersistence()
    view.cleanup()
    persistence.destroy()
    actions.destroy()
    actor.stop()
    vi.restoreAllMocks()
    await database.close()
  })

  /** Renders the top bar and the menu from the same controller and persistence snapshots as AppLayout. */
  function menu() {
    const scene = actor.getSnapshot().context.scene
    const media = new MediaCatalogue({ fetch: async () => Response.json({ media: [] }), readSize: async () => null, ensureSceneSaved: async () => undefined })
    return jsx('div', {
      children: [
        jsx(EditorTopBar, { controller: actor, actions, persistence, media, scene, history: actions.getHistoryState() }),
        jsx(EditorMenuRegion, {
          controller: actor,
          actions,
          persistence,
          media,
          scene,
          getAuthorTimeMs: () => 0,
        }),
      ],
    })
  }

  /** Mounts the real player circuit on the loaded scene and starts playback. */
  async function startPlayback() {
    const coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    const host = document.createElement('div')
    document.body.append(host)
    const player = createScenePlayerBridge(host, actor, coordination)
    await expect.poll(() => coordination.transport.getState()?.status).toBeDefined()
    coordination.transport.play()
    await expect.poll(() => coordination.transport.getState()?.status).toBe('playing')
    return {
      coordination,
      destroy: () => {
        player.destroy()
        coordination.destroy()
        host.remove()
      },
    }
  }

  const sceneOptions = () => [...view.container.querySelectorAll<HTMLButtonElement>('#editor-scene-list button')]

  /** Clicks the scene's row of the list, as the author does. */
  function chooseScene(sceneId: string): void {
    view.container.querySelector<HTMLButtonElement>(`#editor-scene-option-${sceneId}`)!.click()
    view.root.flush()
  }

  /** The scene the list highlights as the current one. */
  const currentScene = () => sceneOptions().find((option) => option.getAttribute('aria-current') === 'true')?.id.replace('editor-scene-option-', '')

  /** Whether the whole list refuses a choice. */
  const listDisabled = () => sceneOptions().every((option) => option.disabled)

  it('keeps the list on the loaded scene across renders and return visits', async () => {
    expect(currentScene()).toBe('beta')
    chooseScene('alpha')
    await expect.poll(() => actor.getSnapshot().context.currentSceneId).toBe('alpha')
    await persistence.flush()
    view.root.flush()

    expect(currentScene()).toBe('alpha')
    expect(await repository.findActiveSceneId()).toBe('alpha')

    chooseScene('beta')
    await expect.poll(() => actor.getSnapshot().context.currentSceneId).toBe('beta')
    await persistence.flush()
    view.root.flush()
    expect(currentScene()).toBe('beta')
    expect(await repository.findActiveSceneId()).toBe('beta')
  })

  it('commits pending edits and drains delayed writes before loading or activating the next scene', async () => {
    let releaseWrite!: () => void
    const writeGate = new Promise<void>((resolve) => { releaseWrite = resolve })
    let signalWrite!: () => void
    const writeStarted = new Promise<void>((resolve) => { signalWrite = resolve })
    interceptRequest = async (request) => {
      if (request.method !== 'PUT' || !request.url.endsWith('/api/scenes/beta')) return
      signalWrite()
      await writeGate
    }
    actions.runCommand({ name: 'setDecor', args: { decorId: 'root', patch: { style: { color: 'blue' } } } })
    await writeStarted
    const pendingEdit = actor.on('flushPending', () => {
      actions.runCommand({ name: 'setDecor', args: { decorId: 'root', patch: { style: { color: 'gold' } } } })
    })

    try {
      chooseScene('alpha')
      await Promise.resolve()
      expect(actor.getSnapshot().context.currentSceneId).toBe('beta')
      expect(requests).not.toContain('GET /api/scenes/alpha')
      expect(listDisabled()).toBe(true)
    } finally {
      pendingEdit.unsubscribe()
      releaseWrite()
    }

    await expect.poll(() => actor.getSnapshot().context.currentSceneId).toBe('alpha')
    await persistence.flush()
    view.root.flush()
    expect((await repository.findScene('beta'))?.scene.decors.root?.style?.color).toBe('gold')
    expect(await repository.findActiveSceneId()).toBe('alpha')
    expect(actions.getHistoryState()).toEqual({ canUndo: false, canRedo: false })

    chooseScene('beta')
    await expect.poll(() => actor.getSnapshot().context.currentSceneId).toBe('beta')
    await persistence.flush()
    expect(actor.getSnapshot().context.scene?.decors.root?.style?.color).toBe('gold')
    expect(await repository.findActiveSceneId()).toBe('beta')
  })

  it('keeps the current scene and reports a revision conflict before any target load', async () => {
    await repository.saveScene(sceneFixture('beta', 'Beta elsewhere'), 0)
    actions.runCommand({ name: 'setDecor', args: { decorId: 'root', patch: { style: { color: 'gold' } } } })
    chooseScene('alpha')
    await persistence.flush()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    view.root.flush()

    expect(persistence.getStatus().kind).toBe('error')
    expect(actor.getSnapshot().context.currentSceneId).toBe('beta')
    expect(actor.getSnapshot().context.scene?.decors.root?.style?.color).toBe('gold')
    expect(requests).not.toContain('GET /api/scenes/alpha')
    expect(currentScene()).toBe('beta')
  })

  it('keeps the list on the current scene when a choice is refused again after a save already in error', async () => {
    await repository.saveScene(sceneFixture('beta', 'Beta elsewhere'), 0)
    actions.runCommand({ name: 'setDecor', args: { decorId: 'root', patch: { style: { color: 'gold' } } } })
    chooseScene('alpha')
    await persistence.flush()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    view.root.flush()
    expect(persistence.getStatus().kind).toBe('error')

    chooseScene('alpha')
    await persistence.flush()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    view.root.flush()

    expect(actor.getSnapshot().context.currentSceneId).toBe('beta')
    expect(currentScene()).toBe('beta')
  })

  it('waits for activation before allowing another catalogue change', async () => {
    let releaseActivation!: () => void
    const activationGate = new Promise<void>((resolve) => { releaseActivation = resolve })
    let signalActivation!: () => void
    const activationStarted = new Promise<void>((resolve) => { signalActivation = resolve })
    interceptRequest = async (request) => {
      if (request.method !== 'PUT' || !request.url.endsWith('/api/active-scene')) return
      signalActivation()
      await activationGate
    }

    try {
      chooseScene('alpha')
      await activationStarted
      view.root.flush()
      expect(listDisabled()).toBe(true)
      chooseScene('beta')
      expect(actor.getSnapshot().context.currentSceneId).toBe('alpha')
    } finally {
      releaseActivation()
    }

    await expect.poll(async () => {
      view.root.flush()
      return listDisabled()
    }).toBe(false)
    expect(await repository.findActiveSceneId()).toBe('alpha')
  })

  it('pauses a running playback before saving and loading the chosen scene', async () => {
    const playback = await startPlayback()
    const statusAtLoad: unknown[] = []
    interceptRequest = async (request) => {
      if (request.url.endsWith('/api/scenes/alpha')) {
        statusAtLoad.push(playback.coordination.transport.getState()?.status, actor.getSnapshot().value)
      }
    }

    try {
      chooseScene('alpha')
      await expect.poll(() => actor.getSnapshot().context.currentSceneId).toBe('alpha')
      await expect.poll(() => actor.getSnapshot().value).toBe('idle')

      expect(statusAtLoad).toEqual([expect.not.stringMatching(/^playing$/), { switchingScene: 'preparing' }])
      expect(await repository.findActiveSceneId()).toBe('alpha')
    } finally {
      playback.destroy()
    }
  })

  it('stays paused on the current scene when a change requested during playback cannot save', async () => {
    await repository.saveScene(sceneFixture('beta', 'Beta elsewhere'), 0)
    actions.runCommand({ name: 'setDecor', args: { decorId: 'root', patch: { style: { color: 'gold' } } } })
    await persistence.flush()
    const playback = await startPlayback()

    try {
      chooseScene('alpha')
      await expect.poll(() => actor.getSnapshot().value).toBe('idle')

      expect(playback.coordination.transport.getState()?.status).not.toBe('playing')
      expect(actor.getSnapshot().context.currentSceneId).toBe('beta')
      expect(requests).not.toContain('GET /api/scenes/alpha')
    } finally {
      playback.destroy()
    }
  })

  it('pauses a running playback before deleting the current scene and loading its replacement', async () => {
    const playback = await startPlayback()
    const statusAtDeletion: unknown[] = []
    interceptRequest = async (request) => {
      if (request.method === 'DELETE') statusAtDeletion.push(playback.coordination.transport.getState()?.status)
    }

    try {
      view.root.flush()
      view.container.querySelector<HTMLButtonElement>('#editor-menu-file')!.click()
      view.root.flush()
      view.container.querySelector<HTMLButtonElement>('#editor-menu-item-delete-scene')!.click()
      await expect.poll(() => actor.getSnapshot().context.currentSceneId).toBe('alpha')
      await expect.poll(() => actor.getSnapshot().value).toBe('idle')

      expect(statusAtDeletion).toEqual([expect.not.stringMatching(/^playing$/)])
      expect(await repository.findScene('beta')).toBeNull()
      expect(await repository.findActiveSceneId()).toBe('alpha')
    } finally {
      playback.destroy()
    }
  })

  /** Types in the scene search, as the author does. */
  function search(text: string): void {
    const field = view.container.querySelector<HTMLInputElement>('#editor-scene-search')!
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    view.root.flush()
  }

  it('lists only the scenes whose title matches the search, ignoring case and accents', () => {
    search('ALP')
    expect(sceneOptions().map((option) => option.textContent)).toEqual(['Alpha'])
    search('')
    expect(sceneOptions().map((option) => option.textContent)).toEqual(['Alpha', 'Beta'])
  })

  it('says so when no scene matches, and keeps the current scene highlighted among the matches', () => {
    search('zzz')
    expect(sceneOptions()).toEqual([])
    expect(view.container.querySelector('#editor-scene-empty')?.textContent).toBe('Aucun résultat')
    search('bet')
    expect(currentScene()).toBe('beta')
  })

  it('switches to a scene chosen among the search results', async () => {
    search('alp')
    chooseScene('alpha')
    await expect.poll(() => actor.getSnapshot().context.currentSceneId).toBe('alpha')
  })

  it('creates a new scene by one entry of the facade, from the button of the Scene tab', () => {
    const before = actor.getSnapshot().context.currentSceneId
    view.container.querySelector<HTMLButtonElement>('#editor-create-scene')!.click()
    view.root.flush()
    expect(actor.getSnapshot().context.currentSceneId).not.toBe(before)
  })
})
