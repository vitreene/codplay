ALTER TABLE media_resources ADD COLUMN width_px INTEGER CHECK (width_px IS NULL OR width_px > 0);
ALTER TABLE media_resources ADD COLUMN height_px INTEGER CHECK (height_px IS NULL OR height_px > 0);

CREATE UNIQUE INDEX media_resources_content
  ON media_resources(content_sha256)
  WHERE content_sha256 IS NOT NULL;

CREATE TABLE scene_media (
  scene_id TEXT NOT NULL,
  media_id TEXT NOT NULL,
  PRIMARY KEY (scene_id, media_id),
  FOREIGN KEY (scene_id) REFERENCES editor_scenes(scene_id) ON DELETE CASCADE,
  FOREIGN KEY (media_id) REFERENCES media_resources(media_id) ON DELETE CASCADE
);

ALTER TABLE contents ADD COLUMN media_fit TEXT CHECK (media_fit IN ('cover', 'contain'));
