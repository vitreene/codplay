import { describe, expect, it, vi } from 'vitest'
import { LearningAdminThemeFacade } from './learning-admin-theme-facade'
import type { LearningProjectApiClient } from '../persistence/learning-project-api-client'
import type { LearningTheme, LearningThemeSettings } from '../themes/theme-types'

describe('LearningAdminThemeFacade', () => {
  it('ignores a theme response from a project that is no longer active', async () => {
    const firstThemes = deferred<readonly LearningTheme[]>()
    const secondThemes = deferred<readonly LearningTheme[]>()
    const settings: LearningThemeSettings = { assignedThemeIds: [], activeThemeIds: [] }
    let listRequest = 0
    const api = {
      listThemes: () => listRequest++ === 0 ? firstThemes.promise : secondThemes.promise,
      readThemeSettings: async () => settings,
      setThemeSettings: async (_projectId: string, next: LearningThemeSettings) => next,
      createTheme: async (name: string) => ({ id: name, name }),
      deleteTheme: async () => undefined,
      watchProjectStylesheet: () => () => undefined,
      readProjectStylesheet: async (projectId: string) => `.${projectId} {}`,
    } satisfies Pick<LearningProjectApiClient,
      'listThemes' | 'readThemeSettings' | 'setThemeSettings' | 'createTheme' | 'deleteTheme'
      | 'watchProjectStylesheet' | 'readProjectStylesheet'>
    const onStylesheet = vi.fn()
    const facade = new LearningAdminThemeFacade(api, () => undefined)
    facade.stylesheetChanged.subscribe(onStylesheet)
    facade.setProject('project-a', true)
    facade.setProject('project-b', true)
    secondThemes.resolve([{ id: 'theme-b', name: 'Thème B' }])
    await Promise.resolve()
    await Promise.resolve()
    firstThemes.resolve([{ id: 'theme-a', name: 'Thème A' }])
    await Promise.resolve()
    await Promise.resolve()

    expect(facade.getView()).toMatchObject({
      projectId: 'project-b',
      themes: [{ id: 'theme-b', name: 'Thème B' }],
      loading: false,
    })
    expect(onStylesheet).toHaveBeenCalledWith({ projectId: 'project-b', cssText: '.project-b {}' })
    facade.dispose()
  })
})

/** Creates a controllable response for one asynchronous owner operation. */
function deferred<T>(): Readonly<{ promise: Promise<T>; resolve: (value: T) => void }> {
  let resolve = (_value: T): void => undefined
  const promise = new Promise<T>((settle) => { resolve = settle })
  return { promise, resolve }
}
