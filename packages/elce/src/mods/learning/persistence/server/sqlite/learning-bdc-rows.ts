import { BDC_TYPE } from '../../../learning-definition'
import { EVALUATION_RESULT_BRANCH } from '../../../evaluation/learning-evaluation-config'
import type { LearningBdc } from '../../../document/learning-document-types'
import { prepareContentBlockInsert } from '../../../../../resources/document/persistence/sqlite/content-block-queries'
import { encodeSqliteText as serializedText } from '../../../../../resources/document/persistence/sqlite/sqlite-text-values'
import { prepareCardInsert } from '../../../../../resources/bdcs/card/persistence/sqlite/card-queries'
import { prepareCarouselInsert } from '../../../../../resources/bdcs/carousel/persistence/sqlite/carousel-queries'
import { prepareQuestionInsert } from '../../../../../resources/bdcs/question/persistence/sqlite/question-queries'
import { prepareSectionInsert } from '../../../../../resources/bdcs/section/persistence/sqlite/section-queries'
import { prepareStatisticalGraphInsert } from '../../../../../resources/bdcs/statistical-graph/persistence/sqlite/statistical-graph-queries'
import { executePreparedQueries, executePreparedQuery, queryRows, requireValue } from '../../../../../core/persistence/sqlite/sqlite-statements'
import type { ProjectDatabase } from '../../../../../core/persistence/sqlite/sqlite-statements'

/** Detail tables a BDC owns, with the column that names the BDC; deleting from them releases the BDC's detail rows. */
const BDC_DETAIL_TABLES = [
  ['list_bdcs', 'content_block_id'],
  ['avatars', 'content_block_id'],
  ['sections', 'content_block_id'],
  ['questions', 'content_block_id'],
  ['evaluation_result_branches', 'result_content_block_id'],
  ['carousels', 'content_block_id'],
  ['cards', 'content_block_id'],
  ['statistical_graphs', 'content_block_id'],
] as const

/** Writes the rows of one BDC unit: its identity row and the detail rows of its type. */
export class LearningBdcRows {
  /** The transaction the rows are written in. */
  private readonly database: ProjectDatabase
  /** The project the rows belong to. */
  private readonly projectId: string

  /** Builds the writer for one project. */
  public constructor(database: ProjectDatabase, projectId: string) {
    this.database = database
    this.projectId = projectId
  }

  /** Deletes the detail rows of a BDC, so they can be written again or left removed. */
  public async releaseDetails(bdcId: string): Promise<void> {
    for (const [table, column] of BDC_DETAIL_TABLES) {
      await queryRows(this.database, `DELETE FROM ${table} WHERE project_id = ? AND ${column} = ?`, [this.projectId, bdcId])
    }
  }

  /** Creates or updates the identity row of a BDC. */
  public async upsertIdentity(bdc: LearningBdc): Promise<void> {
    await executePreparedQuery(this.database, prepareContentBlockInsert(this.projectId, bdc))
  }

  /** Inserts the detail row matching the BDC's type. */
  public async insertDetails(bdc: LearningBdc): Promise<void> {
    const { database, projectId } = this
    switch (bdc.type) {
      case BDC_TYPE.LIST:
        await queryRows(database, 'INSERT INTO list_bdcs (project_id, content_block_id, content_json) VALUES (?, ?, ?)', [projectId, bdc.id, JSON.stringify(requireValue(bdc.list, `Liste manquante : ${bdc.id}`))])
        return
      case BDC_TYPE.AVATAR:
        await queryRows(database, 'INSERT INTO avatars (project_id, content_block_id, content_json) VALUES (?, ?, ?)', [projectId, bdc.id, JSON.stringify(requireValue(bdc.avatar, `Avatar manquant : ${bdc.id}`))])
        return
      case BDC_TYPE.SECTION:
        await executePreparedQuery(database, prepareSectionInsert(projectId, bdc.id, requireValue(bdc.section, `Section manquante : ${bdc.id}`)))
        return
      case BDC_TYPE.QUESTION:
        await executePreparedQueries(database, prepareQuestionInsert(projectId, bdc.id, requireValue(bdc.question, `Question manquante : ${bdc.id}`)))
        return
      case BDC_TYPE.EVALUATION_RESULT: {
        const result = requireValue(bdc.evaluationResult, `Résultat manquant : ${bdc.id}`)
        const branches = [
          { branch: EVALUATION_RESULT_BRANCH.SUCCESS, content: result.success },
          { branch: EVALUATION_RESULT_BRANCH.FAILURE, content: result.failure },
        ] as const
        for (const { branch, content } of branches) {
          await queryRows(database, `
            INSERT INTO evaluation_result_branches (
              project_id, result_content_block_id, branch, message, action, card_content_block_id, action_label
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
          `, [projectId, bdc.id, branch, null, content.action?.type ?? null, content.cardBdcId,
            content.action === null ? null : serializedText(content.action.label)])
        }
        return
      }
      case BDC_TYPE.CAROUSEL:
        await executePreparedQuery(database, prepareCarouselInsert(projectId, bdc.id, requireValue(bdc.carousel, `Carousel manquant : ${bdc.id}`)))
        return
      case BDC_TYPE.CARD:
        await executePreparedQuery(database, prepareCardInsert(projectId, bdc.id, requireValue(bdc.card, `Carte manquante : ${bdc.id}`)))
        return
      case BDC_TYPE.STATISTICAL_GRAPH:
        await executePreparedQuery(database, prepareStatisticalGraphInsert(projectId, bdc.id, requireValue(bdc.statisticalGraph, `Graphe manquant : ${bdc.id}`)))
        return
      case BDC_TYPE.SUMMARY:
        return
    }
  }
}
