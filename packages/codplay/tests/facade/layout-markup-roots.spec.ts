/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler, type SceneDoc } from '../../src'

/** Creates a scheduler whose frame advancement stays under test control. */
function createManualScheduler(): CodPlayFrameScheduler {
  return {
    request: () => 1,
    cancel: () => undefined,
  }
}

/** One story whose single layout perso renders the given markup with the given root properties. */
function createLayoutScene(markup: string, initial: Readonly<Record<string, unknown>>): SceneDoc {
  return {
    id: 'layout-roots',
    stories: {
      main: {
        id: 'main',
        initial: { move: '@root' },
        persos: [{
          id: 'stage',
          type: 'layout',
          initial: { move: '@root', markup, ...initial },
          actions: {},
        }],
      },
    },
  } as unknown as SceneDoc
}

describe('layout markup roots', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
  })

  /**
   * Mounts one scene and returns the diagnostics published through the engine output, which also
   * receives those emitted while the instance materializes its components.
   */
  async function mountAndCollect(scene: SceneDoc): Promise<readonly { code: string; severity: string; details?: unknown }[]> {
    const root = document.createElement('main')
    document.body.append(root)
    const diagnostics: { code: string; severity: string; details?: unknown }[] = []
    codplay = new CodPlay({
      frameScheduler: createManualScheduler(),
      pauseOnDocumentHidden: false,
      engine: { diagnosticOutput: (diagnostic) => diagnostics.push(diagnostic) },
    })
    const build = codplay.build({ scene })
    expect(build.ok).toBe(true)
    if (!build.ok) return []
    const instance = codplay.instances.create({
      instanceId: 'layout-roots-test',
      compiledScene: build.compiledScene,
      functions: build.functions,
      root,
    })
    codplay.engine.advance(0)
    await instance.telco.play()
    codplay.engine.advance(16)
    return diagnostics
  }

  it('warns once when a markup with several roots carries root properties that apply to no node', async () => {
    const diagnostics = await mountAndCollect(createLayoutScene(
      '<section></section><p></p>',
      { className: 'stage', attr: { role: 'group' } },
    ))
    const warnings = diagnostics.filter((diagnostic) => diagnostic.code === 'RUNTIME_MARKUP_MULTIPLE_ROOTS')
    expect(warnings).toEqual([expect.objectContaining({
      severity: 'warning',
      details: expect.objectContaining({
        context: expect.objectContaining({ persoKey: 'main:stage', properties: ['className', 'attr'] }),
      }),
    })])
  })

  it('does not warn for a single root, nor for several roots without root properties', async () => {
    const single = await mountAndCollect(createLayoutScene('<main><section></section><p></p></main>', { className: 'stage' }))
    expect(single.map((diagnostic) => diagnostic.code)).not.toContain('RUNTIME_MARKUP_MULTIPLE_ROOTS')
    codplay?.destroy()
    codplay = undefined
    const bare = await mountAndCollect(createLayoutScene('<section></section><p></p>', {}))
    expect(bare.map((diagnostic) => diagnostic.code)).not.toContain('RUNTIME_MARKUP_MULTIPLE_ROOTS')
  })
})
