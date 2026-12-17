import { ELCE_DOCUMENT_VERSION } from '../document/learning-document'
import type { UnitDefinition } from '../../../core/units/unit-types'
import { unitIdOf } from '../../../core/units/unit-key'
import { LEARNING_UNIT_KIND } from './learning-unit-types'
import type { LearningDocumentUnit } from './learning-unit-types'

/** Builds the definition of a kind whose value carries the id written in its key. */
function identifiedKind(kind: string): UnitDefinition<{ readonly id: string }> {
  return {
    kind,
    validate(value, key) {
      if (value.id !== unitIdOf(key)) throw new Error(`Unité ${key} : l'identifiant ${value.id} ne correspond pas à sa clé.`)
    },
  }
}

const documentDefinition: UnitDefinition<LearningDocumentUnit> = {
  kind: LEARNING_UNIT_KIND.DOCUMENT,
  validate(value) {
    if (value.version !== ELCE_DOCUMENT_VERSION) throw new Error(`Version de document inattendue : ${String(value.version)}`)
  },
}

const scenarioDefinition: UnitDefinition<readonly unknown[]> = {
  kind: LEARNING_UNIT_KIND.SCENARIO,
  validate(value, key) {
    if (!Array.isArray(value)) throw new Error(`Unité ${key} : la liste d'entrées est attendue.`)
  },
}

const catalogDefinition: UnitDefinition<{ readonly pageIds: readonly string[]; readonly bdcIds: readonly string[] }> = {
  kind: LEARNING_UNIT_KIND.CATALOG,
  validate(value) {
    if (!Array.isArray(value.pageIds) || !Array.isArray(value.bdcIds)) throw new Error('Unité catalog : deux listes d’identifiants sont attendues.')
  },
}

/** Lists the unit definitions of a Learning document; each owner enriches its own later. */
export const LEARNING_UNIT_DEFINITIONS: readonly UnitDefinition[] = [
  documentDefinition as UnitDefinition,
  scenarioDefinition as UnitDefinition,
  catalogDefinition as UnitDefinition,
  identifiedKind(LEARNING_UNIT_KIND.CHAPTER) as UnitDefinition,
  identifiedKind(LEARNING_UNIT_KIND.PAGE) as UnitDefinition,
  identifiedKind(LEARNING_UNIT_KIND.BDC) as UnitDefinition,
  identifiedKind(LEARNING_UNIT_KIND.MEDIA) as UnitDefinition,
]
