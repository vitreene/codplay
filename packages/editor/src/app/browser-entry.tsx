import { WaveformAnalyzer } from '@codplay/takes'
import { run } from 'remix/spa'
import { createActor } from 'xstate'
import { createEmptyEditorScene } from './scenes/editor-scene'
import { controllerMachine } from './controller/controller-machine'
import { EditorActionsFacade } from './facades/editor-actions-facade'
import { installFonts } from '../decor-editor/fonts/font-catalogue'
import { MediaCatalogue } from './media/media-catalogue'
import { readMediaSize } from './media/media-size'
import { EditorScenePersistence } from './persistence/editor-scene-persistence'
import { createEditorSpaRouter } from './remix/editor-spa-router'

/** Creates and disposes the single editor actor, persistence adapter, and Remix SPA runtime. */
async function startEditor(): Promise<void> {
  installFonts()
  const persistence = new EditorScenePersistence()
  const persistedScene = await persistence.open()
  const controller = createActor(controllerMachine)
  controller.start()

  const actions = new EditorActionsFacade(controller)
  persistence.attach(controller)
  actions.loadScene(persistedScene ?? createEmptyEditorScene('Scène de travail'))

  // A media is imported into a saved scene: the pending writes are flushed first.
  const media = new MediaCatalogue({
    fetch: (input, init) => fetch(input, init),
    readSize: readMediaSize,
    ensureSceneSaved: () => persistence.flush(),
    analyze: async (file) => ({ waveform: await new WaveformAnalyzer().analyze(file) }),
  })
  void media.open()

  const runtime = run(createEditorSpaRouter(controller, actions, persistence, media), {
    fallback: <p id="editor-remix-loading" role="status">Chargement de l’éditeur…</p>,
  })
  await runtime.ready()

  const dispose = async (): Promise<void> => {
    await persistence.flush()
    runtime.dispose()
    persistence.destroy()
    actions.destroy()
    controller.stop()
  }
  window.addEventListener('pagehide', () => void dispose(), { once: true })
}

void startEditor().catch((error: unknown) => {
  console.error('Le démarrage Remix de l’éditeur a échoué.', error)
})
