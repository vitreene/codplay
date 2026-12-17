import { BDC_TYPE } from '../../learning-definition'
import type { LearningBdc } from '../../document/learning-document-types'

/** Raises a domain validation error from a command transformation. */
export function fail(message: string): never {
  throw new Error(message)
}

/** Returns a Section payload after checking the bdc's discriminated type. */
export function requireSectionData(bdc: LearningBdc): NonNullable<LearningBdc['section']> {
  switch (bdc.type) {
    case BDC_TYPE.SECTION:
      switch (bdc.section) {
        case null:
          fail(`Bdc Section incomplet : ${bdc.id}`)
        default:
          return bdc.section
      }
    default:
      fail(`Bdc non textuel : ${bdc.id}`)
  }
}
