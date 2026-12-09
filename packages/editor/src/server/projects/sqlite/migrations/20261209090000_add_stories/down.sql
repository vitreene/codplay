DROP INDEX capsule_items_root_order;
CREATE UNIQUE INDEX capsule_items_root_order
  ON capsule_items(scene_id, order_key)
  WHERE parent_capsule_id IS NULL;
ALTER TABLE capsule_items DROP COLUMN story_id;

ALTER TABLE zones DROP COLUMN story_id;
ALTER TABLE items DROP COLUMN attached_story_id;
ALTER TABLE editor_scenes DROP COLUMN stories_json;
