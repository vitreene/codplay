ALTER TABLE contents DROP COLUMN media_fit;
DROP TABLE scene_media;
DROP INDEX media_resources_content;
ALTER TABLE media_resources DROP COLUMN height_px;
ALTER TABLE media_resources DROP COLUMN width_px;
