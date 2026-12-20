ALTER TABLE editor_scenes ADD COLUMN master_track_json TEXT;
ALTER TABLE editor_scenes ADD COLUMN author_duration_ms INTEGER CHECK (author_duration_ms IS NULL OR author_duration_ms >= 0);
ALTER TABLE contents DROP COLUMN waveform_json;
