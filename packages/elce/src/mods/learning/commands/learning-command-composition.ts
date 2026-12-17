import { LearningDocumentCommandService } from './learning-document-command-service'
import { learningDocumentService } from '../document/learning-document-service'
import { ElceAnchorReferenceService } from '../../../resources/anchoring/domain/anchor-reference-service'
import { ElceCardService } from '../../../resources/bdcs/card/domain/card-service'
import { ElceCarouselService } from '../../../resources/bdcs/carousel/domain/carousel-service'
import { ElceEvaluationResultService } from '../evaluation/domain/learning-evaluation-result-service'
import { ElceQuestionService } from '../../../resources/bdcs/question/domain/question-service'
import { ElceStatisticalGraphService } from '../../../resources/bdcs/statistical-graph/domain/statistical-graph-service'

/** Builds the current Learning command services as one domain composition. */
export function createLearningDocumentCommandService(): LearningDocumentCommandService {
  const resources = {
    anchorReferenceService: new ElceAnchorReferenceService(),
    questionService: new ElceQuestionService(),
    evaluationResultService: new ElceEvaluationResultService(),
    carouselService: new ElceCarouselService(),
    cardService: new ElceCardService(),
    statisticalGraphService: new ElceStatisticalGraphService(),
  }
  return new LearningDocumentCommandService(
    learningDocumentService,
    resources,
  )
}

export const learningDocumentCommandService = createLearningDocumentCommandService()
