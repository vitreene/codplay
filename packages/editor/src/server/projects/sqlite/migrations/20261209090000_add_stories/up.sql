ALTER TABLE editor_scenes ADD COLUMN stories_json TEXT;
ALTER TABLE items ADD COLUMN attached_story_id TEXT;
ALTER TABLE zones ADD COLUMN story_id TEXT;

-- The first level of each story has its own order keys: the story is part of a first-level place.
ALTER TABLE capsule_items ADD COLUMN story_id TEXT;
DROP INDEX capsule_items_root_order;
CREATE UNIQUE INDEX capsule_items_root_order
  ON capsule_items(scene_id, COALESCE(story_id, ''), order_key)
  WHERE parent_capsule_id IS NULL;
