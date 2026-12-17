ALTER TABLE evaluation_result_branches
  ADD COLUMN card_content_block_id TEXT;

ALTER TABLE evaluation_result_branches
  ADD COLUMN action_label TEXT;

UPDATE evaluation_result_branches
SET card_content_block_id = result_content_block_id || '-result-' || branch || '-card-' || lower(hex(randomblob(16)));

UPDATE evaluation_result_branches
SET action_label = CASE
  WHEN branch = 'success' AND action = 'replay' THEN 'Relire les réponses'
  WHEN branch = 'success' AND action = 'menu' THEN 'Retour au menu'
  WHEN branch = 'failure' AND action = 'retry' THEN 'Recommencer l’évaluation'
  WHEN branch = 'failure' AND action = 'menu' THEN 'Retour au menu'
  WHEN action IS NULL THEN NULL
  ELSE action
END;

INSERT INTO content_blocks (
  project_id, content_block_id, content_block_type, preset_id, appearance_json
)
SELECT
  result.project_id,
  branch.card_content_block_id,
  'card',
  'text-short-basic',
  NULL
FROM evaluation_result_branches AS branch
JOIN content_blocks AS result
  ON result.project_id = branch.project_id
  AND result.content_block_id = branch.result_content_block_id
  AND result.content_block_type = 'evaluation-result';

INSERT INTO content_block_placements (
  project_id, content_block_id, page_id, parent_content_block_id, position,
  duration_ms, intro_transition_ref, outro_transition_ref
)
SELECT
  project_id,
  card_content_block_id,
  NULL,
  result_content_block_id,
  CASE branch WHEN 'success' THEN 0 ELSE 1 END,
  NULL,
  NULL,
  NULL
FROM evaluation_result_branches;

INSERT INTO cards (
  project_id, content_block_id, media_id, overline, title, description,
  message, note, caption, image_position, image_fit
)
SELECT
  project_id,
  card_content_block_id,
  NULL,
  CASE branch WHEN 'success' THEN 'Réussite' ELSE 'Échec' END,
  NULL,
  NULL,
  message,
  NULL,
  NULL,
  'left',
  'cover'
FROM evaluation_result_branches;

UPDATE projects
SET format_version = 18
WHERE mod_key = 'learning' AND format_version < 18;
