import type { UnitDefinition } from '../../../core/units/unit-types'
import { unitIdOf, unitKindOf } from '../../../core/units/unit-key'
import { QUIZ_HUNT_UNIT_KIND } from './quiz-hunt-unit-types'
import type { QuizHuntDocumentUnit } from './quiz-hunt-unit-types'

/** Reads an object shape at the unit boundary. */
function record(value: unknown, key: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`Unité ${key} : un objet est attendu.`)
  return value as Record<string, unknown>
}

/** Requires string fields on one persisted unit object. */
function requireStrings(value: Record<string, unknown>, key: string, names: readonly string[]): void {
  if (names.some((name) => typeof value[name] !== 'string')) throw new Error(`Unité ${key} : identifiant ou texte invalide.`)
}

/** Checks number fields that SQLite and runtime calculations both consume. */
function requireFiniteNumbers(value: Record<string, unknown>, key: string, names: readonly string[]): void {
  if (names.some((name) => typeof value[name] !== 'number' || !Number.isFinite(value[name]))) {
    throw new Error(`Unité ${key} : valeur numérique invalide.`)
  }
}

/** Builds an identified unit kind with both value shape and key identity checks. */
function identifiedKind(kind: string, validate: (value: Record<string, unknown>, key: string) => void): UnitDefinition {
  return {
    kind,
    validate(value, key) {
      const unit = record(value, key)
      requireStrings(unit, key, ['id'])
      if (unit.id !== unitIdOf(key)) throw new Error(`Unité ${key} : l'identifiant ${String(unit.id)} ne correspond pas à sa clé.`)
      validate(unit, key)
    },
  }
}

/** Validates the identity, appearance and settings held by the document unit. */
function validateDocumentUnit(value: QuizHuntDocumentUnit, key: string): void {
  const unit = record(value, key)
  requireStrings(unit, key, ['id', 'name'])
  if (typeof unit.settings !== 'object' || unit.settings === null || Array.isArray(unit.settings)) {
    throw new Error(`Unité ${key} : réglages Quiz Hunt invalides.`)
  }
  const settings = unit.settings as Record<string, unknown>
  if (!Array.isArray(settings.groups)) throw new Error(`Unité ${key} : groupes Quiz Hunt invalides.`)
  settings.groups.forEach((value) => {
    const group = record(value, key)
    requireStrings(group, key, ['id', 'name', 'color'])
  })
  requireStrings(settings, key, ['successCardBdcId', 'failureCardBdcId'])
  requireFiniteNumbers(settings, key, ['seed', 'timeBudgetMs', 'clueDelayMs', 'feedbackDelayMs'])
  if (typeof settings.random !== 'boolean' || typeof settings.extraEnabled !== 'boolean'
    || typeof settings.authoringGridDebug !== 'boolean'
    || settings.extraTriggerPageId !== null && typeof settings.extraTriggerPageId !== 'string') {
    throw new Error(`Unité ${key} : réglages Quiz Hunt invalides.`)
  }
  if (unit.appearance !== undefined && (typeof unit.appearance !== 'object' || unit.appearance === null || Array.isArray(unit.appearance))) {
    throw new Error(`Unité ${key} : apparence invalide.`)
  }
}

/** Validates the ordered entries of the root or one chapter scenario unit. */
function validateScenario(value: readonly unknown[], key: string): void {
  if (!Array.isArray(value)) throw new Error(`Unité ${key} : une liste ordonnée est attendue.`)
  if (key !== 'scenario:root') {
    if (value.some((pageId) => typeof pageId !== 'string')) throw new Error(`Unité ${key} : identifiant de page invalide.`)
    return
  }
  value.forEach((entryValue) => {
    const entry = record(entryValue, key)
    if (entry.kind === 'page') {
      requireStrings(entry, key, ['pageId'])
      return
    }
    if (entry.kind === 'chapter') {
      requireStrings(entry, key, ['chapterId'])
      return
    }
    throw new Error(`Unité ${key} : entrée racine invalide.`)
  })
}

/** Lists the unit definitions of a Quiz Hunt document. */
export const QUIZ_HUNT_UNIT_DEFINITIONS: readonly UnitDefinition[] = [
  {
    kind: QUIZ_HUNT_UNIT_KIND.DOCUMENT,
    validate: validateDocumentUnit,
  },
  {
    kind: QUIZ_HUNT_UNIT_KIND.SCENARIO,
    validate: validateScenario,
  },
  {
    kind: QUIZ_HUNT_UNIT_KIND.CATALOG,
    validate(value, key) {
      const catalog = record(value, key)
      if (!Array.isArray(catalog.pageIds) || !Array.isArray(catalog.bdcIds)
        || [...catalog.pageIds, ...catalog.bdcIds].some((id) => typeof id !== 'string')) {
        throw new Error(`Unité ${key} : deux listes d’identifiants sont attendues.`)
      }
    },
  },
  identifiedKind(QUIZ_HUNT_UNIT_KIND.CHAPTER, (chapter, key) => {
    requireStrings(chapter, key, ['name'])
    if (!['questions', 'finals', 'introduction'].includes(String(chapter.type))) throw new Error(`Unité ${key} : rôle de banque invalide.`)
  }),
  identifiedKind(QUIZ_HUNT_UNIT_KIND.PAGE, (page, key) => {
    requireStrings(page, key, ['name', 'type'])
    if (!['summary', 'flux', 'diapo'].includes(String(page.type))
      || !Array.isArray(page.bdcIds) || page.bdcIds.some((id) => typeof id !== 'string')
      || typeof page.mandatory !== 'boolean'
      || page.colorId !== null && typeof page.colorId !== 'string'
      || page.chapterId !== null && typeof page.chapterId !== 'string') {
      throw new Error(`Unité ${key} : page Quiz Hunt invalide.`)
    }
  }),
  identifiedKind(QUIZ_HUNT_UNIT_KIND.BDC, (bdc, key) => {
    requireStrings(bdc, key, ['type', 'presetId'])
    if (bdc.pageId !== null && typeof bdc.pageId !== 'string'
      || bdc.parentBdcId !== null && typeof bdc.parentBdcId !== 'string') {
      throw new Error(`Unité ${key} : placement BDC invalide.`)
    }
  }),
  identifiedKind(QUIZ_HUNT_UNIT_KIND.MEDIA, (media, key) => {
    requireStrings(media, key, ['name', 'mimeType', 'caption'])
    requireFiniteNumbers(media, key, ['size'])
  }),
]

/** Checks a unit value against its Quiz Hunt definition. */
export function assertQuizHuntUnit(key: string, value: unknown): void {
  const definition = QUIZ_HUNT_UNIT_DEFINITIONS.find((candidate) => candidate.kind === unitKindOf(key))
  if (definition === undefined) throw new Error(`Type d'unité inconnu : ${key}`)
  definition.validate(value, key)
}
