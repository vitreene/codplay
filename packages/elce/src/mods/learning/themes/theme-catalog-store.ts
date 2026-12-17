import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { watchFile, unwatchFile } from 'node:fs'
import { join } from 'node:path'
import postcss from 'postcss'
import type { LearningTheme, LearningThemeSettings } from './theme-types'
import { createLearningThemeTemplate } from './learning-theme-template'

type ThemeCatalog = {
  themes: LearningTheme[]
  projects: Record<string, LearningThemeSettings>
}

const EMPTY_SETTINGS: LearningThemeSettings = { assignedThemeIds: [], activeThemeIds: [] }
const LAYER_ORDER = '@layer elce.base, elce.defaults, elce.admin, elce.author;'

/** Persists local custom theme sources and publishes their last valid compiled CSS. */
export class LearningThemeCatalogStore {
  private readonly directory: string
  private readonly catalogPath: string
  private onProjectStylesheet: (projectId: string, cssText: string) => void
  private readonly watchTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly watchers = new Map<string, (current: import('node:fs').Stats, previous: import('node:fs').Stats) => void>()

  private constructor(
    directory: string,
    onProjectStylesheet: (projectId: string, cssText: string) => void,
  ) {
    this.directory = directory
    this.catalogPath = join(directory, 'catalog.json')
    this.onProjectStylesheet = onProjectStylesheet
  }

  /** Opens the catalog and restores watchers for source files edited externally. */
  public static async open(
    directory: string,
    onProjectStylesheet: (projectId: string, cssText: string) => void,
  ): Promise<LearningThemeCatalogStore> {
    const store = new LearningThemeCatalogStore(directory, onProjectStylesheet)
    await mkdir(join(directory, 'compiled'), { recursive: true })
    try {
      await readFile(store.catalogPath, 'utf8')
    } catch (error: unknown) {
      if (!isMissingFile(error)) throw error
      await store.writeCatalog({ themes: [], projects: {} })
    }
    const catalog = await store.readCatalog()
    await Promise.all(catalog.themes.map(async (theme) => {
      try {
        await store.compileSource(theme.id, await readFile(store.sourcePath(theme.id), 'utf8'))
      } catch {
        // A previous valid compiled file remains active when its source is invalid.
      }
      store.watchTheme(theme.id)
    }))
    return store
  }

  /** Lists the custom themes available to the local Admin panel. */
  public async list(): Promise<readonly LearningTheme[]> {
    return (await this.readCatalog()).themes.map((theme) => ({
      ...theme,
      sourcePath: this.sourcePath(theme.id),
    }))
  }

  /** Connects valid local CSS changes to the existing project event stream. */
  public setStylesheetPublisher(publish: (projectId: string, cssText: string) => void): void {
    this.onProjectStylesheet = publish
  }

  /** Creates one source file from the shared CSS format used by presets and customs. */
  public async create(name: string): Promise<LearningTheme> {
    const normalizedName = name.trim()
    if (normalizedName.length === 0 || normalizedName.length > 80) throw new Error('Le nom du thème est invalide.')
    const theme = { id: `theme-${randomUUID()}`, name: normalizedName }
    const sourcePath = this.sourcePath(theme.id)
    const source = createLearningThemeTemplate()
    const catalog = await this.readCatalog()
    await writeFile(sourcePath, source, 'utf8')
    await this.compileSource(theme.id, source)
    await this.writeCatalog({ ...catalog, themes: [...catalog.themes, theme] })
    this.watchTheme(theme.id)
    return { ...theme, sourcePath }
  }

  /** Removes one theme and drops it from all document assignments. */
  public async delete(themeId: string): Promise<void> {
    const catalog = await this.readCatalog()
    if (!catalog.themes.some((theme) => theme.id === themeId)) return
    const projects = Object.fromEntries(Object.entries(catalog.projects).map(([projectId, settings]) => {
      const assignedThemeIds = settings.assignedThemeIds.filter((id) => id !== themeId)
      const activeThemeIds = settings.activeThemeIds.filter((id) => id !== themeId)
      return [projectId, { assignedThemeIds, activeThemeIds }]
    }))
    this.unwatchTheme(themeId)
    await rm(this.sourcePath(themeId), { force: true })
    await rm(this.compiledPath(themeId), { force: true })
    await this.writeCatalog({ themes: catalog.themes.filter((theme) => theme.id !== themeId), projects })
    await Promise.all(Object.keys(projects).map((projectId) => this.publishProjectStylesheet(projectId)))
  }

  /** Replaces assignments and active decorations for one document. */
  public async setProjectSettings(
    projectId: string,
    settings: LearningThemeSettings,
  ): Promise<void> {
    const catalog = await this.readCatalog()
    const knownIds = new Set(catalog.themes.map((theme) => theme.id))
    const assignedThemeIds = unique(settings.assignedThemeIds)
    const activeThemeIds = unique(settings.activeThemeIds)
    if (assignedThemeIds.some((id) => !knownIds.has(id))
      || activeThemeIds.some((id) => !assignedThemeIds.includes(id))) {
      throw new Error('Les thèmes actifs doivent appartenir au catalogue et être affectés au document.')
    }
    await this.writeCatalog({
      ...catalog,
      projects: { ...catalog.projects, [projectId]: { assignedThemeIds, activeThemeIds } },
    })
    await this.publishProjectStylesheet(projectId)
  }

  /** Reads the theme assignment for one document. */
  public async projectSettings(projectId: string): Promise<LearningThemeSettings> {
    return (await this.readCatalog()).projects[projectId] ?? EMPTY_SETTINGS
  }

  /** Returns the last valid compiled CSS for one document's active custom themes. */
  public async projectStylesheet(projectId: string): Promise<string> {
    const catalog = await this.readCatalog()
    const activeThemeIds = catalog.projects[projectId]?.activeThemeIds ?? []
    const sources = await Promise.all(activeThemeIds.map(async (id) => {
      try {
        return await readFile(this.compiledPath(id), 'utf8')
      } catch (error: unknown) {
        if (isMissingFile(error)) return ''
        throw error
      }
    }))
    return [LAYER_ORDER, ...sources].join('\n')
  }

  /** Releases file watchers and pending recompilation callbacks. */
  public close(): void {
    for (const themeId of this.watchers.keys()) this.unwatchTheme(themeId)
    for (const timer of this.watchTimers.values()) clearTimeout(timer)
    this.watchTimers.clear()
  }

  /** Validates one saved source and publishes only a successful compilation. */
  private async recompileWatchedTheme(themeId: string): Promise<void> {
    try {
      const source = await readFile(this.sourcePath(themeId), 'utf8')
      await this.compileSource(themeId, source)
      const catalog = await this.readCatalog()
      const projectIds = Object.entries(catalog.projects)
        .filter(([, settings]) => settings.activeThemeIds.includes(themeId))
        .map(([projectId]) => projectId)
      await Promise.all(projectIds.map((projectId) => this.publishProjectStylesheet(projectId)))
    } catch {
      // The last valid compiled file remains active until the source parses again.
    }
  }

  /** Validates CSS with PostCSS and removes empty rules from the compiled copy. */
  private async compileSource(themeId: string, source: string): Promise<void> {
    const root = postcss.parse(source, { from: this.sourcePath(themeId) })
    const hasLayerOrder = root.nodes?.some((node) => node.type === 'atrule'
      && node.name === 'layer'
      && node.params.trim() === 'elce.base, elce.defaults, elce.admin, elce.author'
      && node.nodes === undefined)
    const rootIsLayered = root.nodes?.every((node) => node.type === 'comment'
      || node.type === 'atrule'
      && node.name === 'layer'
      && (node.params.trim() === 'elce.admin' && node.nodes !== undefined
        || node.params.trim() === 'elce.base, elce.defaults, elce.admin, elce.author' && node.nodes === undefined))
    if (!hasLayerOrder || !rootIsLayered) {
      throw new Error('La feuille custom doit déclarer l’ordre des couches et placer ses règles dans elce.admin.')
    }
    root.walkRules((rule) => {
      rule.nodes?.forEach((node) => {
        if (node.type === 'comment') node.remove()
      })
      if (rule.nodes?.length === 0) rule.remove()
    })
    root.walkAtRules((atRule) => {
      atRule.nodes?.forEach((node) => {
        if (node.type === 'comment') node.remove()
      })
      if (atRule.nodes !== undefined && atRule.nodes.length === 0) atRule.remove()
    })
    await writeFile(this.compiledPath(themeId), root.toString(), 'utf8')
  }

  /** Reads one project CSS file and publishes the compiled aggregate. */
  private async publishProjectStylesheet(projectId: string): Promise<void> {
    this.onProjectStylesheet(projectId, await this.projectStylesheet(projectId))
  }

  /** Reads and validates the persisted catalog at its filesystem boundary. */
  private async readCatalog(): Promise<ThemeCatalog> {
    const value: unknown = JSON.parse(await readFile(this.catalogPath, 'utf8'))
    if (!isCatalog(value)) throw new Error('Le catalogue CSS Elcé est invalide.')
    return value
  }

  /** Writes one complete catalog snapshot. */
  private writeCatalog(catalog: ThemeCatalog): Promise<void> {
    return writeFile(this.catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8')
  }

  /** Registers a bounded watcher for one stable theme identifier. */
  private watchTheme(themeId: string): void {
    if (this.watchers.has(themeId)) return
    const listener = (current: import('node:fs').Stats, previous: import('node:fs').Stats): void => {
      if (current.mtimeMs === previous.mtimeMs && current.size === previous.size) return
      const timer = this.watchTimers.get(themeId)
      if (timer !== undefined) clearTimeout(timer)
      this.watchTimers.set(themeId, setTimeout(() => {
        this.watchTimers.delete(themeId)
        void this.recompileWatchedTheme(themeId)
      }, 120))
    }
    watchFile(this.sourcePath(themeId), { interval: 500 }, listener)
    this.watchers.set(themeId, listener)
  }

  /** Stops the source watcher for one removed theme. */
  private unwatchTheme(themeId: string): void {
    const listener = this.watchers.get(themeId)
    if (listener === undefined) return
    unwatchFile(this.sourcePath(themeId), listener)
    this.watchers.delete(themeId)
  }

  /** Resolves a validated source filename inside the theme data directory. */
  private sourcePath(themeId: string): string {
    return join(this.directory, `${requireThemeId(themeId)}.css`)
  }

  /** Resolves a compiled copy filename inside the theme data directory. */
  private compiledPath(themeId: string): string {
    return join(this.directory, 'compiled', `${requireThemeId(themeId)}.css`)
  }
}

/** Recognizes catalog JSON loaded from the local data directory. */
function isCatalog(value: unknown): value is ThemeCatalog {
  if (typeof value !== 'object' || value === null || !('themes' in value) || !('projects' in value)) return false
  const candidate = value as Partial<ThemeCatalog>
  return Array.isArray(candidate.themes)
    && candidate.themes.every((theme) => isRecord(theme)
      && typeof theme.id === 'string'
      && /^theme-[0-9a-f-]{36}$/.test(theme.id)
      && typeof theme.name === 'string')
    && isRecord(candidate.projects)
    && Object.values(candidate.projects).every((settings) => isRecord(settings)
      && isStringArray(settings.assignedThemeIds)
      && isStringArray(settings.activeThemeIds))
}

/** Rejects path fragments before they reach a theme file resolver. */
function requireThemeId(value: string): string {
  if (!/^theme-[0-9a-f-]{36}$/.test(value)) throw new Error('Identifiant de thème invalide.')
  return value
}

/** Removes repeated values while retaining their authored order. */
function unique(values: readonly string[]): string[] {
  return [...new Set(values)]
}

/** Recognizes a non-array record read from persistent theme storage. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Checks a list of serialized theme identifiers. */
function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

/** Recognizes a missing-file error while opening a new local catalog. */
function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}
