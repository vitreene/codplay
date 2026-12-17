import { mkdir, rm } from 'node:fs/promises'
import { MediaApiController } from '../../../../core/server/media/media-api-controller'
import { createMediaFileStorage, removeUnreferencedMediaFiles } from '../../../../core/server/media/media-file-storage'
import type { SqliteDatabase } from 'remix/data-table/sqlite'
import { LearningSqliteProjectPersistence } from '../../persistence/server/sqlite/learning-sqlite-project-persistence'
import { createLearningApiRouter } from './learning-api-router'
import { LearningThemeCatalogStore } from '../../themes/theme-catalog-store'

/** Composes Learning API resources on the product-owned SQLite connection. */
export interface LearningServerComposition {
  readonly router: ReturnType<typeof createLearningApiRouter>
  readonly media: MediaApiController
  close(): void
}

/** Creates Learning persistence, project/test-state routes, and media services. */
export async function createLearningServerComposition(options: Readonly<{
  database: SqliteDatabase
  mediaDirectory: string
  themeDirectory: string
  adminEnabled: boolean
}>): Promise<LearningServerComposition> {
  const persistence = new LearningSqliteProjectPersistence(options.database)
  const fileStorage = createMediaFileStorage(options.mediaDirectory)
  const temporaryDirectory = `${options.mediaDirectory}.incoming`
  await rm(temporaryDirectory, { recursive: true, force: true })
  await mkdir(temporaryDirectory, { recursive: true })
  await removeUnreferencedMediaFiles(fileStorage, persistence)
  const media = new MediaApiController(persistence, fileStorage, temporaryDirectory)
  const themes = await LearningThemeCatalogStore.open(options.themeDirectory, () => undefined)
  const router = createLearningApiRouter(persistence, media, undefined, undefined, themes, options.adminEnabled)
  return { router, media, close: () => themes.close() }
}
