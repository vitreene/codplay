import { BDC_TYPE, PAGE_TYPE } from '../../learning-definition'
import type { LearningPage } from '../../document/learning-document-types'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import { fail } from '../operations/command-helpers'
import { assertQuestionMediaAllowed } from '../operations/media-commands'
import type { BdcCheckLookup } from './bdc-checks'

/** Checks what one page holds: at most one Question, and the content a Diapo accepts. */
export function assertPageContentInvariants(page: LearningPage, lookup: BdcCheckLookup, resources: LearningCommandResourceServices): void {
  const questions = page.bdcIds.flatMap((bdcId) => {
    const bdc = lookup.bdc(bdcId)
    switch (bdc?.type) {
      case BDC_TYPE.QUESTION:
        return [bdc]
      default:
        return []
    }
  })
  if (questions.length > 1) fail(`Une page ne peut contenir qu’une Question : ${page.id}`)
  switch (page.type) {
    case PAGE_TYPE.FLUX:
      break
    case PAGE_TYPE.DIAPO: {
      const avatars = page.bdcIds.filter((id) => lookup.bdc(id)?.type === BDC_TYPE.AVATAR)
      const principal = page.bdcIds.filter((id) => lookup.bdc(id)?.type !== BDC_TYPE.AVATAR)
      if (avatars.length > 1 || principal.length > 1) fail(`Une Diapo accepte un contenu principal et un seul Avatar : ${page.id}`)
      const carouselCount = page.bdcIds.filter((bdcId) => lookup.bdc(bdcId)?.type === BDC_TYPE.CAROUSEL).length
      if (avatars.length === 1 && carouselCount !== 1) fail(`Un Avatar de Diapo doit être placé à côté de son Carousel : ${page.id}`)
      const unsupportedBdc = page.bdcIds.find((bdcId) => {
        const type = lookup.bdc(bdcId)?.type
        switch (type) {
          case BDC_TYPE.AVATAR:
          case BDC_TYPE.CAROUSEL:
          case BDC_TYPE.QUESTION:
          case BDC_TYPE.CARD:
          case BDC_TYPE.STATISTICAL_GRAPH:
          case BDC_TYPE.SUMMARY:
            return false
          case BDC_TYPE.EVALUATION_RESULT:
            return !lookup.pageBelongsToEvaluationChapter(page)
          default:
            return true
        }
      })
      if (carouselCount > 1) fail(`Une page Diapo ne peut contenir qu’un BDC Carousel : ${page.id}`)
      if (unsupportedBdc !== undefined) fail(`Le BDC ${unsupportedBdc} n’est pas pris en charge dans une page Diapo.`)
      return
    }
  }
  for (const bdc of questions) {
    if (bdc.question === null) fail(`Bdc Question incomplet : ${bdc.id}`)
    resources.questionService.assertValid(bdc.question)
    if (bdc.question?.mediaId != null) assertQuestionMediaAllowed(lookup, bdc.question.mediaId)
  }
}
