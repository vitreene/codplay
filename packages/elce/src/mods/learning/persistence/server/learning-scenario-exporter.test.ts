import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { BDC_TYPE, DEFAULT_PRESET_ID } from '../../../../mods/learning/learning-definition'
import { ELCE_SCENARIO, ELCE_SCENARIO_HANDLERS } from '../../../../mods/learning/reading/learning-reading-events'
import { PAGE_LOCATION } from '../../../../mods/learning/organization/learning-page-placement'
import {
  applyDocumentCommand,
  createCarouselBdcCommand,
  createPageCommand,
  createQuestionBdcCommand,
  createStandaloneCardBdcCommand,
} from '../../integration/fixtures/learning-command-fixture'
import { ListService } from '../../../../resources/list/domain/list-service'
import { learningDocumentService } from '../../document/learning-document-service'
import { createElcePlayerScenario } from '../../reading/learning-player'
import { exportLearningSightyPackage } from './learning-scenario-exporter'
import { runElceScormPackage } from '../../../../server/export/scorm-package-runner'

describe('Elcé Sighty package export', () => {
  it('exports the preview scenario as an autonomous ZIP with intact scene packages and media', async () => {
    const imageBytes = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><title>Elce export fixture</title></svg>',
    )
    let document = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: {
        id: 'media-export-fixture',
        name: 'visuel-export.svg',
        mimeType: 'image/svg+xml',
        size: imageBytes.byteLength,
        caption: '',
      },
    })
    document = applyDocumentCommand(document, {
      type: 'media.add',
      media: { id: 'media-unused-catalog', name: 'ancien.svg', mimeType: 'image/svg+xml', size: 1, caption: '' },
    })
    document = applyDocumentCommand(document, {
      type: 'bdc.create',
      bdcId: 'bdc-export-card',
      bdcType: BDC_TYPE.CARD,
      presetId: DEFAULT_PRESET_ID.IMAGE_TITLE,
      placement: { kind: 'page', pageId: 'page-a' },
    })
    const exportCard = document.bdcs.find((bdc) => bdc.id === 'bdc-export-card')?.card
    if (exportCard === undefined || exportCard === null) throw new Error('The image-title export Card has no content.')
    document = applyDocumentCommand(document, {
      type: 'bdc.card.update',
      bdcId: 'bdc-export-card',
      card: { ...exportCard, title: 'Titre exporté' },
    })
    document = applyDocumentCommand(document, {
      type: 'bdc.card.media.set',
      bdcId: 'bdc-export-card',
      mediaId: 'media-export-fixture',
    })
    document = applyDocumentCommand(document, {
      type: 'appearance.background.set',
      target: { kind: 'bdc', bdcId: 'bdc-export-card' },
      value: { kind: 'gradient', id: 'background-surface' },
    })
    document = applyDocumentCommand(document, createCarouselBdcCommand('bdc-export-carousel', 'page-a', 2))
    document = applyDocumentCommand(document, createQuestionBdcCommand('bdc-export-question', 'page-a', 3))
    document = applyDocumentCommand(document, createStandaloneCardBdcCommand('bdc-export-list-card', 'page-a', DEFAULT_PRESET_ID.TEXT_SHORT))
    const carouselCard = document.bdcs.find((bdc) => bdc.parentBdcId === 'bdc-export-carousel' && bdc.type === BDC_TYPE.CARD)
    if (carouselCard === undefined) throw new Error('The export Carousel has no Card.')
    const listService = new ListService()
    const listFixtures = [
      { bdcId: 'list-section-export', ownerBdcId: 'bdc-section-1', delayMs: 125 },
      { bdcId: 'list-card-export', ownerBdcId: 'bdc-export-list-card', delayMs: 250 },
      { bdcId: 'list-carousel-export', ownerBdcId: carouselCard.id, delayMs: 375 },
    ]
    for (const { bdcId, ownerBdcId, delayMs } of listFixtures) {
      document = applyDocumentCommand(document, {
        type: 'bdc.list.insert',
        bdcId,
        ownerBdcId,
        content: { type: 'doc', content: [{ type: 'listBdc', attrs: { bdcId } }] },
        ...(ownerBdcId === 'bdc-section-1' ? { markup: `<div data-elce-list-bdc="" bdcid="${bdcId}"></div>` } : {}),
        list: {
          ...listService.createDefault('row'),
          rows: [{ id: 'row', text: `Ligne ${bdcId}`, delayMs }],
        },
      })
    }
    document = applyDocumentCommand(document, {
      type: 'chapter.create',
      chapterId: 'chapter-export-next',
      name: 'Chapitre suivant',
    })
    document = applyDocumentCommand(document, createPageCommand({
      pageId: 'page-export-next',
      bdcId: 'bdc-export-next',
      name: 'Page suivante',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-export-next' },
    }))
    document = applyDocumentCommand(document, {
      type: 'profile.definition.update',
      profile: {
        ...document.data.profile,
        properties: [{ id: 'profile-export-audience', name: 'audience', label: 'Public', type: 'text', required: true, choices: [] }],
        fieldPropertyIds: ['profile-export-audience'],
      },
    })

    const externalWorkingDirectory = await mkdtemp(join(tmpdir(), 'elce-external-export-'))
    let zipBytes: Uint8Array
    try {
      vi.stubEnv('INIT_CWD', externalWorkingDirectory)
      zipBytes = await exportLearningSightyPackage(document.toJSON(), new Map([
        ['media-export-fixture', imageBytes],
      ]))
    } finally {
      vi.unstubAllEnvs()
      await rm(externalWorkingDirectory, { recursive: true, force: true })
    }
    const files = unzipSync(zipBytes)
    const readText = (path: string): string => {
      const value = files[path]
      if (value === undefined) throw new Error(`Missing ZIP entry: ${path}`)
      return strFromU8(value)
    }
    const scenarioManifest = JSON.parse(readText('export-manifest.json')) as {
      format: string
      scenario: string
      scenes: Record<string, string>
    }
    const distributionManifest = JSON.parse(readText('distribution-manifest.json')) as {
      format: string
      entry: string
      runtime: Record<string, string>
    }
    const expectedScenario = createElcePlayerScenario({
      document,
      mediaSources: { 'media-export-fixture': './media/media-0.svg' },
    })

    expect(scenarioManifest.format).toBe('sighty.scenario-package.v2')
    expect(scenarioManifest.scenario).toBe('scenario.mjs')
    expect(Object.keys(scenarioManifest.scenes)).toEqual(Object.keys(expectedScenario.scenes ?? {}))
    expect(distributionManifest).toEqual({
      format: 'sighty.application-package.v1',
      entry: 'loader.mjs',
      scenario: 'export-manifest.json',
      runtime: {
        codplay: 'runtime/codplay.js',
        sighty: 'runtime/sighty.js',
        engine: 'runtime/elce-engine.js',
      },
    })
    expect(files['runtime/codplay.js']).toBeDefined()
    expect(files['runtime/sighty.js']).toBeDefined()
    expect(files['runtime/elce-engine.js']).toBeDefined()
    expect(files['runtime/elce-engine-manifest.json']).toBeDefined()
    expect(readText('runtime/elce-engine.js')).not.toContain('aliceblue')
    expect(files['runtime/engine.js']).toBeUndefined()
    expect(JSON.parse(readText('runtime/elce-engine-manifest.json'))).toMatchObject({
      format: 'codplay.site-engine.v1',
      entry: 'elce-engine.js',
    })
    expect(strFromU8(files['runtime/sighty.js']!)).toMatch(/from\s*["']\.\/codplay\.js["']/)
    expect(strFromU8(files['runtime/elce-engine.js']!)).toMatch(/from\s*["']\.\/codplay\.js["']/)
    expect(readText('runtime/elce-engine.js')).toContain('sourceAdapterFactories')
    expect(readText('loader.mjs')).toMatch(/from\s*["']\.\/runtime\/elce-engine\.js["']/)
    expect(readText('loader.mjs')).toContain('owner.load(packagePath, { root })')
    expect(readText('README.md')).toContain("loadSightyPackage({ root: '#player' })")
    const scenarioModuleText = readText('scenario.mjs')
    expect(scenarioModuleText).not.toContain('.elce-export')
    expect(scenarioModuleText).not.toContain('ElceDocument')
    expect(scenarioModuleText).not.toContain('createElcePlayerScenario')
    expect(scenarioModuleText).not.toContain('documentData')
    const packagedScenario = await import(`data:text/javascript;base64,${Buffer.from(scenarioModuleText).toString('base64')}`) as {
      scenario?: {
        scenes?: Record<string, unknown>
        data?: { chapters?: Record<string, Readonly<{ name?: string }>> }
        actions?: Record<string, unknown>
        views?: unknown
      }
    }
    expect(Object.keys(packagedScenario.scenario?.scenes ?? {})).toEqual(Object.keys(scenarioManifest.scenes))
    expect(packagedScenario.scenario?.data?.chapters?.['chapter-1']?.name).toBe('Chapitre 1')
    expect(packagedScenario.scenario?.actions?.[ELCE_SCENARIO_HANDLERS.NAVIGATE_SCORM_CHAPTER]).toBeTypeOf('function')
    expect(JSON.stringify(packagedScenario.scenario?.views) ?? '')
      .not.toContain(ELCE_SCENARIO_HANDLERS.NAVIGATE_SCORM_CHAPTER)

    const pagePackageRoot = scenarioManifest.scenes['scene-page-a']
    expect(pagePackageRoot).toBeDefined()
    const pagePackageManifest = JSON.parse(readText(`${pagePackageRoot}export-manifest.json`)) as {
      format: string
      scene: string
      resources: readonly { file: string }[]
      styleSheet?: { file: string }
    }
    expect(pagePackageManifest.format).toBe('codplay.scene-package.v1')
    expect(pagePackageManifest.scene).toBe('scene/scene.json')
    expect(files[`${pagePackageRoot}${pagePackageManifest.scene}`]).toBeDefined()
    const compiledPageScene = JSON.parse(readText(`${pagePackageRoot}${pagePackageManifest.scene}`)) as {
      scene?: { stories?: Record<string, { state?: Record<string, unknown> }> }
    }
    expect(compiledPageScene.scene?.stories).toBeDefined()
    expect(JSON.stringify(compiledPageScene)).toContain('elce-card--image-title')
    expect(JSON.stringify(compiledPageScene)).toContain('Titre exporté')
    const pageStoryState = compiledPageScene.scene?.stories?.['page-a-page']?.state ?? {}
    const carouselStoryState = compiledPageScene.scene?.stories?.['page-a-bdc-export-carousel']?.state ?? {}
    for (const { bdcId, delayMs } of listFixtures) {
      const state = bdcId === 'list-carousel-export' ? carouselStoryState : pageStoryState
      expect(Object.values(state)).toContainEqual(expect.objectContaining({
        rows: [expect.objectContaining({
          revealEventName: expect.stringContaining(bdcId),
          offsetMs: delayMs,
        })],
      }))
      expect(JSON.stringify(compiledPageScene)).toContain(`Ligne ${bdcId}`)
    }
    expect(pagePackageManifest.styleSheet).toBeDefined()
    const pageStyleSheet = strFromU8(files[`${pagePackageRoot}${pagePackageManifest.styleSheet!.file}`]!)
    expect(pageStyleSheet).toContain('ac-grid-carousel')
    expect(pageStyleSheet).toContain('.elce-dot-leader-paragraph')
    expect(pageStyleSheet).toContain('align-items: baseline')
    expect(pageStyleSheet).toContain('border-block-end: 1px dotted currentColor')
    expect(pagePackageManifest.resources.some((resource) => resource.file.endsWith('.svg'))).toBe(true)
    expect(Object.keys(files).some((path) => path.includes('.elce-export'))).toBe(false)
    expect(Object.keys(files).some((path) => path.endsWith('visuel-export.svg'))).toBe(false)
    expect(Object.keys(files).filter((path) => path === 'runtime/codplay.js')).toHaveLength(1)
    expect(Object.keys(files).some((path) => /scenes\/scene-[^/]+\/(codplay|sighty|elce-engine)\.js$/.test(path))).toBe(false)
    const sceneFunctionPaths = Object.keys(files).filter((path) => path.endsWith('/scene/functions.mjs'))
    const sceneFunctionBytes = sceneFunctionPaths.reduce((total, path) => total + files[path]!.byteLength, 0)
    expect(sceneFunctionPaths.length).toBeGreaterThan(0)
    expect(sceneFunctionBytes).toBeLessThan(200_000)
    for (const path of sceneFunctionPaths) {
      const functionsModule = strFromU8(files[path]!)
      expect(functionsModule).not.toMatch(/AutoCapsule|ElceCarouselSceneBuilder|createElcePlayerScenario|ElceDocument/)
    }

    const layoutPackageRoot = scenarioManifest.scenes[ELCE_SCENARIO.LAYOUT_SCENE]
    expect(layoutPackageRoot).toBeDefined()
    const layoutPackageManifest = JSON.parse(readText(`${layoutPackageRoot}export-manifest.json`)) as {
      scene: string
      styleSheet?: { file: string }
    }
    expect(layoutPackageManifest.scene).toBe('scene/scene.json')
    expect(JSON.parse(readText(`${layoutPackageRoot}${layoutPackageManifest.scene}`))).toHaveProperty('scene.stories')
    expect(layoutPackageManifest.styleSheet).toBeDefined()
    expect(files[`${layoutPackageRoot}${layoutPackageManifest.styleSheet!.file}`]).toBeDefined()
    expect(strFromU8(files[`${layoutPackageRoot}${layoutPackageManifest.styleSheet!.file}`]!))
      .toMatch(/\.elce-carousel-media > img,\s*\.elce-carousel-media > video\s*\{[^}]*width: 100%;[^}]*height: 100%;[^}]*object-fit: cover;/)
    const layoutStyleSheet = readText(`${layoutPackageRoot}${layoutPackageManifest.styleSheet!.file}`)
    expect(layoutStyleSheet).toContain('--elce-appearance-background: #fffdf8;')
    expect(layoutStyleSheet).toMatch(/\.elce-player-layout\s*\{[^}]*font-family:\s*Inter,\s*ui-sans-serif,\s*system-ui,\s*sans-serif;/s)
    expect(layoutStyleSheet).toContain('.headings-crimson-text')
    expect(layoutStyleSheet).toContain('.body-dm-sans')
    expect(layoutStyleSheet).toContain('.density-normal')
    expect(layoutStyleSheet).toContain('.elce-card--image-title > .elce-card__title')
    expect(layoutStyleSheet).toContain('font-weight: 700;')
    expect(layoutStyleSheet).toContain('max-inline-size: calc(100% - 2em);')
    expect(layoutStyleSheet).toContain('padding: 0.5em;')
    expect(layoutStyleSheet).toContain('color: var(--elce-appearance-surface-foreground);')
    expect(layoutStyleSheet).toContain('backdrop-filter: blur(0.5rem);')
    expect(layoutStyleSheet).toContain('text-wrap: balance;')
    expect(layoutStyleSheet).not.toContain('mix-blend-mode: difference;')
    expect(layoutStyleSheet).toContain('.card-image-title.has-background')
    expect(layoutStyleSheet).toContain('linear-gradient(135deg, var(--elce-appearance-background), var(--elce-appearance-surface))')
    expect(layoutStyleSheet).not.toContain('.bg-ocean-background')
    expect(layoutStyleSheet).not.toContain('.headings-inter')
    expect(layoutStyleSheet).toContain('var(--elce-appearance-background)')
    expect(Object.keys(files).some((path) => path.includes('/appearance/css/'))).toBe(false)

    const mediaResource = pagePackageManifest.resources.find((resource) => resource.file.endsWith('.svg'))
    expect(mediaResource).toBeDefined()
    expect(strFromU8(files[`${pagePackageRoot}${mediaResource!.file}`]!)).toBe(strFromU8(imageBytes))

    const scorm = await runElceScormPackage(zipBytes, {
      title: document.data.name,
      version: '1.2',
      monoSco: false,
    })
    const scormFiles = unzipSync(scorm.archive)
    const scormManifest = strFromU8(scormFiles['imsmanifest.xml'] ?? new Uint8Array())
    expect(strFromU8(scormFiles[`${layoutPackageRoot}${layoutPackageManifest.styleSheet!.file}`]!))
      .toMatch(/\.elce-player-layout\s*\{[^}]*font-family:\s*Inter,\s*ui-sans-serif,\s*system-ui,\s*sans-serif;/s)
    expect(scorm.packageCount).toBe(1)
    expect(scormManifest).toContain('Chapitre 1')
    expect(scormManifest).toContain('Chapitre suivant')
    expect(scormFiles['chapter-1.html']).toBeDefined()
    expect(scormFiles['chapter-export-next.html']).toBeDefined()
  }, 180_000)

  it('requires bytes for a media source referenced by the Sighty scenes', async () => {
    const bytes = new TextEncoder().encode('<svg/>')
    let document = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: { id: 'media-required', name: 'required.svg', mimeType: 'image/svg+xml', size: bytes.byteLength, caption: '' },
    })
    document = applyDocumentCommand(document, {
      type: 'bdc.create',
      bdcId: 'bdc-required-image',
      bdcType: BDC_TYPE.CARD,
      presetId: 'photo-basic',
      placement: { kind: 'page', pageId: 'page-a' },
    })
    document = applyDocumentCommand(document, {
      type: 'bdc.card.media.set',
      bdcId: 'bdc-required-image',
      mediaId: 'media-required',
    })

    await expect(exportLearningSightyPackage(document.toJSON(), new Map()))
      .rejects.toThrow('Le média « required.svg » est absent de l’export.')
  })
})
