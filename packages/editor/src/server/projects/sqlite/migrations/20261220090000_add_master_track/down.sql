ALTER TABLE contents ADD COLUMN waveform_json TEXT;
ALTER TABLE editor_scenes DROP COLUMN author_duration_ms;
ALTER TABLE editor_scenes DROP COLUMN master_track_json;
