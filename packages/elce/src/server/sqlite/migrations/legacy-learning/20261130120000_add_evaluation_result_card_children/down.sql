UPDATE evaluation_result_branches
SET message = (
  SELECT cards.message
  FROM cards
  WHERE cards.project_id = evaluation_result_branches.project_id
    AND cards.content_block_id = evaluation_result_branches.card_content_block_id
)
WHERE card_content_block_id IS NOT NULL;

DELETE FROM content_blocks
WHERE content_block_type = 'card'
  AND content_block_id IN (
    SELECT card_content_block_id
    FROM evaluation_result_branches
    WHERE card_content_block_id IS NOT NULL
  );

UPDATE projects
SET format_version = 17
WHERE mod_key = 'learning' AND format_version = 18;

ALTER TABLE evaluation_result_branches
  DROP COLUMN action_label;

ALTER TABLE evaluation_result_branches
  DROP COLUMN card_content_block_id;
