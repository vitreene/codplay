import type { UnitRule } from '../../../../core/units/unit-rules'
import type { UnitChange, UnitReader } from '../../../../core/units/unit-types'
import { unitIdOf, unitKindOf } from '../../../../core/units/unit-key'
import type { LearningDocument } from '../../document/learning-document'
import type { LearningBdc, LearningDocumentData, LearningPage } from '../../document/learning-document-types'
import { SCENARIO_ENTRY_KIND } from '../../organization/learning-organization-config'
import type { ScenarioEntry } from '../../organization/learning-scenario-entry-types'
import { BDC_TYPE } from '../../learning-definition'
import { learningProfileService } from '../../profile/domain/learning-profile-service'
import { LEARNING_UNIT_KIND, ROOT_SCENARIO_KEY, chapterUnitKey } from '../../units/learning-unit-types'
import type { LearningCatalogUnit, LearningDocumentUnit } from '../../units/learning-unit-types'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import { assertAppearanceSettings, assertCustomAppearanceColors } from './appearance-checks'
import { assertBdcInvariants } from './bdc-checks'
import { fail } from '../operations/command-helpers'
import { assertBdcChildren, assertBdcPlacement } from './bdc-relation-checks'
import { assertPageContentInvariants } from './page-checks'
import { assertChapterPageIndex, assertEveryChapterIsInTheTree, assertPageBdcs, assertPagePlacement, assertScenarioEntries } from './scenario-checks'
import { createUnitLookup } from './learning-unit-lookup'
import { DOCUMENT_UNIT_KEY } from '../../units/learning-unit-types'

/** Lists the changes that leave a unit in place, with its value after. */
function writtenValues<T>(changes: readonly UnitChange[]): readonly Readonly<{ before: T | undefined; after: T }>[] {
  return changes.flatMap((change) => change.after === undefined ? [] : [{ before: change.before as T | undefined, after: change.after as T }])
}

/** The project palette and the project appearance are valid whenever the `document` unit changed them. */
const documentAppearanceRule: UnitRule = {
  name: 'document-appearance',
  triggers: [LEARNING_UNIT_KIND.DOCUMENT],
  check(_reader, changes) {
    for (const { before, after } of writtenValues<LearningDocumentUnit>(changes)) {
      if (before?.customAppearanceColors !== after.customAppearanceColors) assertCustomAppearanceColors(after.customAppearanceColors)
      if (before?.appearance !== after.appearance) assertAppearanceSettings(after.appearance, true, false)
    }
  },
}

/** A page's local appearance is valid whenever the page unit changed it. */
const pageAppearanceRule: UnitRule = {
  name: 'page-appearance',
  triggers: [LEARNING_UNIT_KIND.PAGE],
  check(_reader, changes) {
    for (const { before, after } of writtenValues<LearningPage>(changes)) {
      if (before?.appearance !== after.appearance) assertAppearanceSettings(after.appearance, false, false)
    }
  },
}

/** A BDC's local appearance is valid whenever the BDC unit changed it; only Cards accept a gradient. */
const bdcAppearanceRule: UnitRule = {
  name: 'bdc-appearance',
  triggers: [LEARNING_UNIT_KIND.BDC],
  check(_reader, changes) {
    for (const { before, after } of writtenValues<LearningBdc>(changes)) {
      if (before?.appearance !== after.appearance) assertAppearanceSettings(after.appearance, false, after.type === BDC_TYPE.CARD)
    }
  },
}

/** Builds the rules a BDC unit answers to: its payload, the BDCs it owns, the place that holds it, its profile references. */
function bdcRules(resources: LearningCommandResourceServices): readonly UnitRule[] {
  return [
    {
      name: 'bdc-payload',
      triggers: [LEARNING_UNIT_KIND.BDC],
      check(reader, changes) {
        const lookup = createUnitLookup(reader)
        for (const { after } of writtenValues<LearningBdc>(changes)) assertBdcInvariants(after, lookup, resources)
      },
    },
    {
      name: 'bdc-children',
      triggers: [LEARNING_UNIT_KIND.BDC],
      check(reader, changes) {
        const lookup = createUnitLookup(reader)
        for (const { after } of writtenValues<LearningBdc>(changes)) assertBdcChildren(after, lookup, resources)
      },
    },
    {
      name: 'bdc-placement',
      triggers: [LEARNING_UNIT_KIND.BDC],
      check(reader, changes) {
        const lookup = createUnitLookup(reader)
        for (const { after } of writtenValues<LearningBdc>(changes)) assertBdcPlacement(after, lookup, resources)
      },
    },
    {
      name: 'bdc-profile-references',
      triggers: [LEARNING_UNIT_KIND.BDC],
      check(reader, changes) {
        const { profile } = reader.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit
        for (const { after } of writtenValues<LearningBdc>(changes)) learningProfileService.assertBdcProfileReferences(after, profile.properties)
      },
    },
  ]
}

/** Lists the page identifiers an entry list holds directly. */
function pageIdsIn(entries: readonly ScenarioEntry[] | undefined): readonly string[] {
  return (entries ?? []).flatMap((entry) => entry.kind === SCENARIO_ENTRY_KIND.PAGE ? [entry.pageId] : [])
}

/**
 * Builds the rules of the scenario, the pages and the catalog. They read the chapters
 * (never the pages or BDCs) to check the tree, and only the pages a change names to
 * check where a page stands and what it holds.
 */
function scenarioRules(
  readScenarioTree: (reader: UnitReader) => Pick<LearningDocumentData, 'chapters' | 'scenarioEntries'>,
  resources: LearningCommandResourceServices,
): readonly UnitRule[] {
  return [
    {
      name: 'scenario-structure',
      triggers: [LEARNING_UNIT_KIND.SCENARIO, LEARNING_UNIT_KIND.CHAPTER],
      check(reader, changes) {
        const tree = readScenarioTree(reader)
        const lookup = createUnitLookup(reader)
        assertEveryChapterIsInTheTree(tree)
        for (const change of changes) {
          if (change.after === undefined) continue
          if (unitKindOf(change.key) === LEARNING_UNIT_KIND.CHAPTER) {
            assertChapterPageIndex(tree.chapters.find((chapter) => chapter.id === unitIdOf(change.key)) as LearningDocumentData['chapters'][number])
            continue
          }
          const parentChapterId = change.key === ROOT_SCENARIO_KEY ? null : unitIdOf(change.key) as string
          const entries = change.after as readonly ScenarioEntry[]
          assertScenarioEntries(tree, lookup, parentChapterId, entries, (change.before ?? []) as readonly ScenarioEntry[])
          const kept = new Set(pageIdsIn(entries))
          for (const pageId of pageIdsIn(change.before as readonly ScenarioEntry[] | undefined)) {
            if (!kept.has(pageId)) assertPagePlacement(pageId, lookup.page(pageId), undefined, lookup)
          }
        }
      },
    },
    {
      name: 'page-placement',
      triggers: [LEARNING_UNIT_KIND.PAGE, LEARNING_UNIT_KIND.CATALOG],
      check(reader, changes) {
        const lookup = createUnitLookup(reader)
        const checked = new Set<string>()
        const checkPage = (pageId: string, previous?: LearningPage): void => {
          if (checked.has(pageId)) return
          checked.add(pageId)
          const page = lookup.page(pageId)
          assertPagePlacement(pageId, page, previous ?? page, lookup)
          if (page !== undefined) assertPageBdcs(page, lookup)
        }
        for (const change of changes) {
          if (unitKindOf(change.key) === LEARNING_UNIT_KIND.PAGE) {
            checkPage(unitIdOf(change.key) as string, change.before as LearningPage | undefined)
            continue
          }
          const before = change.before as LearningCatalogUnit
          const after = change.after as LearningCatalogUnit
          for (const pageId of [...before.pageIds.filter((id) => !after.pageIds.includes(id)), ...after.pageIds.filter((id) => !before.pageIds.includes(id))]) {
            checkPage(pageId)
          }
          for (const bdcId of after.bdcIds.filter((id) => !before.bdcIds.includes(id))) {
            const bdc = lookup.bdc(bdcId)
            if (bdc === undefined) fail(`Bdc inconnu dans le catalogue : ${bdcId}`)
            if (bdc.pageId !== null || bdc.parentBdcId !== null) fail(`Affectation de catalogue incohérente : ${bdcId}`)
          }
        }
      },
    },
    {
      name: 'page-content',
      triggers: [LEARNING_UNIT_KIND.PAGE, LEARNING_UNIT_KIND.BDC],
      check(reader, changes) {
        const lookup = createUnitLookup(reader)
        const pageIds = new Set(changes.flatMap((change) => {
          const after = change.after as LearningPage | LearningBdc | undefined
          if (after === undefined) return []
          return unitKindOf(change.key) === LEARNING_UNIT_KIND.PAGE ? [after.id] : 'pageId' in after && after.pageId !== null ? [after.pageId] : []
        }))
        for (const pageId of pageIds) {
          const page = lookup.page(pageId)
          if (page !== undefined) assertPageContentInvariants(page, lookup, resources)
        }
      },
    },
  ]
}

/**
 * Builds the rules that keep the summary and the profile consistent with the rest of
 * the document. The whole-document check runs only when the summary or the profile
 * itself changed; any other change is checked against what it can break: the
 * background media, the visibility rules' targets, the reading rules and order, and the
 * profile references in a chapter or page name.
 */
function summaryProfileRules(
  readDocument: (reader: UnitReader) => LearningDocument,
  readScenarioTree: (reader: UnitReader) => Pick<LearningDocumentData, 'chapters' | 'scenarioEntries'>,
): readonly UnitRule[] {
  return [
    {
      name: 'summary-profile',
      triggers: [LEARNING_UNIT_KIND.DOCUMENT],
      check(reader, changes) {
        const concerned = changes.some((change) => {
          const before = change.before as LearningDocumentUnit | undefined
          const after = change.after as LearningDocumentUnit
          return before?.summary !== after.summary || before?.profile !== after.profile
        })
        if (concerned) learningProfileService.assertSummaryProfileInvariants(readDocument(reader))
      },
    },
    {
      name: 'profile-targets',
      triggers: [LEARNING_UNIT_KIND.SCENARIO, LEARNING_UNIT_KIND.CHAPTER, LEARNING_UNIT_KIND.PAGE, LEARNING_UNIT_KIND.BDC, LEARNING_UNIT_KIND.MEDIA],
      check(reader, changes) {
        const { profile, summary } = reader.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit
        const lookup = createUnitLookup(reader)
        const removed = changes.some((change) => change.after === undefined)
        const touchesOrder = changes.some((change) => [LEARNING_UNIT_KIND.SCENARIO, LEARNING_UNIT_KIND.CHAPTER].includes(unitKindOf(change.key) as 'scenario' | 'chapter'))
        if (changes.some((change) => unitKindOf(change.key) === LEARNING_UNIT_KIND.MEDIA)) {
          learningProfileService.assertSummaryBackground(summary, summary.backgroundMediaId === null ? undefined : lookup.media(summary.backgroundMediaId))
        }
        if (removed) {
          learningProfileService.assertConstraintTargetsExist(profile, {
            chapter: (id) => reader.has(chapterUnitKey(id)),
            page: (id) => lookup.page(id) !== undefined,
            bdc: (id) => lookup.bdc(id) !== undefined,
          })
        }
        if ((removed || touchesOrder) && profile.readingConstraints.length > 0) {
          learningProfileService.assertReadingConstraints(profile, readScenarioTree(reader), (id) => reader.has(chapterUnitKey(id)))
        }
      },
    },
    {
      name: 'name-profile-references',
      triggers: [LEARNING_UNIT_KIND.CHAPTER, LEARNING_UNIT_KIND.PAGE],
      check(reader, changes) {
        const { profile } = reader.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit
        for (const change of changes) {
          if (change.after === undefined) continue
          const { id, name } = change.after as Readonly<{ id: string; name: LearningPage['name'] }>
          if ((change.before as { name?: unknown } | undefined)?.name === name) continue
          const usage = unitKindOf(change.key) === LEARNING_UNIT_KIND.CHAPTER ? `titre du chapitre ${id}` : `titre de la page ${id}`
          learningProfileService.assertTextProfileReferences(name, usage, profile.properties)
        }
      },
    },
  ]
}

/** Builds the rules of a Learning document; `readDocument` assembles the view a global rule needs. */
export function createLearningUnitRules(
  readDocument: (reader: UnitReader) => LearningDocument,
  readScenarioTree: (reader: UnitReader) => Pick<LearningDocumentData, 'chapters' | 'scenarioEntries'>,
  resources: LearningCommandResourceServices,
): readonly UnitRule[] {
  return [documentAppearanceRule, pageAppearanceRule, bdcAppearanceRule, ...bdcRules(resources), ...scenarioRules(readScenarioTree, resources), ...summaryProfileRules(readDocument, readScenarioTree)]
}
