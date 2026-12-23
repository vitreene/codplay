import type { QuizHuntDocument } from '../../../document/quiz-hunt-document-types'
import { queryRows } from '../../../../../core/persistence/sqlite/sqlite-statements'
import type { ProjectDatabase } from '../../../../../core/persistence/sqlite/sqlite-statements'

/** Writes Quiz Hunt settings and replaces their ordered group rows. */
export async function writeQuizHuntSettingsRows(
  database: ProjectDatabase,
  document: Pick<QuizHuntDocument, 'id' | 'settings'>,
): Promise<void> {
  const { settings } = document
  await queryRows(database, `
    INSERT INTO quiz_hunt_settings (
      project_id, menu_presentation, success_card_bdc_id, failure_card_bdc_id,
      seed, random, time_budget_ms, clue_delay_ms, feedback_delay_ms, extra_enabled,
      extra_trigger_page_id, authoring_grid_debug
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_id) DO UPDATE SET
      menu_presentation = excluded.menu_presentation,
      success_card_bdc_id = excluded.success_card_bdc_id,
      failure_card_bdc_id = excluded.failure_card_bdc_id,
      seed = excluded.seed, random = excluded.random, time_budget_ms = excluded.time_budget_ms,
      clue_delay_ms = excluded.clue_delay_ms, feedback_delay_ms = excluded.feedback_delay_ms,
      extra_enabled = excluded.extra_enabled,
      extra_trigger_page_id = excluded.extra_trigger_page_id,
      authoring_grid_debug = excluded.authoring_grid_debug
  `, [document.id, 'grid', settings.successCardBdcId, settings.failureCardBdcId,
    settings.seed, Number(settings.random), settings.timeBudgetMs,
    settings.clueDelayMs, settings.feedbackDelayMs, Number(settings.extraEnabled), settings.extraTriggerPageId,
    Number(settings.authoringGridDebug)])
  await queryRows(database, 'DELETE FROM quiz_hunt_groups WHERE project_id = ?', [document.id])
  for (const [position, group] of settings.groups.entries()) {
    await queryRows(database, `
      INSERT INTO quiz_hunt_groups (project_id, group_id, name, color, position)
      VALUES (?, ?, ?, ?, ?)
    `, [document.id, group.id, group.name, group.color, position])
  }
}
