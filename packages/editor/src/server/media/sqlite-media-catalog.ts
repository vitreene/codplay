import type { SqliteDatabase } from 'remix/data-table/sqlite'
import type { MediaKind } from '../../app/media/media-config'
import type { MediaAnalysis } from '../../app/media/media-analysis'
import type { StoredMedia } from '../../app/media/media-types'
import { numberValue, queryRows, stringValue, type SceneDatabase, type SqlRow } from '../projects/sqlite/sqlite-rows'

/** What the server knows of a file it has just stored. */
export type NewMedia = Readonly<{
  id: string
  name: string
  mimeType: string
  size: number
  sha256: string
  /** Name of the stored file, which the public URL ends with. */
  fileName: string
  width: number | null
  height: number | null
}>

const MEDIA_COLUMNS = 'media_id, name, mime_type, size_bytes, storage_key, width_px, height_px, analysis_json IS NOT NULL AS analyzed'

/** Catalogue of the imported media, and of the scenes that own them. */
export class SqliteMediaCatalog {
  private readonly database: SqliteDatabase

  /** Creates the catalogue around an already migrated Editor database. */
  constructor(database: SqliteDatabase) {
    this.database = database
  }

  /** Lists every media, oldest first, with the scenes that import it or whose document uses it. */
  async list(): Promise<StoredMedia[]> {
    const rows = await queryRows(this.database, `SELECT ${MEDIA_COLUMNS} FROM media_resources ORDER BY created_at, media_id`)
    return this.withScenes(rows)
  }

  /** Finds the media stored under one file name, as served by its URL. */
  async findByFileName(fileName: string): Promise<StoredMedia | null> {
    return this.findOne('storage_key = ?', fileName)
  }

  /** Finds the media with exactly these bytes. */
  async findByHash(sha256: string): Promise<StoredMedia | null> {
    return this.findOne('content_sha256 = ?', sha256)
  }

  /** Tells whether a scene is saved, so that it can own a media. */
  async sceneExists(sceneId: string): Promise<boolean> {
    return (await queryRows(this.database, 'SELECT scene_id FROM editor_scenes WHERE scene_id = ?', [sceneId])).length > 0
  }

  /** Records a stored file and gives it to a scene, in one transaction. */
  async add(media: NewMedia, sceneId: string): Promise<StoredMedia> {
    await this.database.transaction(async (transaction) => {
      await queryRows(transaction, `
        INSERT INTO media_resources (media_id, name, mime_type, size_bytes, content_sha256, storage_key, created_at, width_px, height_px)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [media.id, media.name, media.mimeType, media.size, media.sha256, media.fileName, new Date().toISOString(), media.width, media.height])
      await giveToScene(transaction, media.id, sceneId)
    })
    return (await this.findOne('media_id = ?', media.id))!
  }

  /** Gives an already known media to a scene. */
  async giveToScene(mediaId: string, sceneId: string): Promise<StoredMedia> {
    await giveToScene(this.database, mediaId, sceneId)
    return (await this.findOne('media_id = ?', mediaId))!
  }

  /** Tells whether the catalogue holds a media. */
  async hasMedia(mediaId: string): Promise<boolean> {
    return (await queryRows(this.database, 'SELECT media_id FROM media_resources WHERE media_id = ?', [mediaId])).length > 0
  }

  /** Reads the analysis attached to a media; null when there is none yet. */
  async analysisOf(mediaId: string): Promise<MediaAnalysis | null> {
    const rows = await queryRows(this.database, 'SELECT analysis_json FROM media_resources WHERE media_id = ?', [mediaId])
    const json = rows[0]?.analysis_json
    return typeof json === 'string' ? JSON.parse(json) as MediaAnalysis : null
  }

  /** Attaches an analysis to a media, replacing the previous one; returns false when the media is unknown. */
  async setAnalysis(mediaId: string, analysis: MediaAnalysis): Promise<boolean> {
    const updated = await queryRows(this.database, 'UPDATE media_resources SET analysis_json = ? WHERE media_id = ? RETURNING media_id', [JSON.stringify(analysis), mediaId])
    return updated.length > 0
  }

  /** Reads the one media matching a condition on its row. */
  private async findOne(condition: string, value: string): Promise<StoredMedia | null> {
    const rows = await queryRows(this.database, `SELECT ${MEDIA_COLUMNS} FROM media_resources WHERE ${condition}`, [value])
    return (await this.withScenes(rows))[0] ?? null
  }

  /** Completes media rows with the scenes that own them: by import, or because their document uses them. */
  private async withScenes(rows: SqlRow[]): Promise<StoredMedia[]> {
    const owners = await queryRows(this.database, `
      SELECT media_id, scene_id FROM scene_media
      UNION
      SELECT media_id, scene_id FROM contents WHERE media_id IS NOT NULL
      ORDER BY scene_id
    `)
    return rows.map((row) => mediaFromRow(row, owners.filter((owner) => owner.media_id === row.media_id).map((owner) => stringValue(owner, 'scene_id'))))
  }
}

/** Gives a media to a scene; giving it twice changes nothing. */
async function giveToScene(database: SceneDatabase, mediaId: string, sceneId: string): Promise<void> {
  await queryRows(database, 'INSERT OR IGNORE INTO scene_media (scene_id, media_id) VALUES (?, ?)', [sceneId, mediaId])
}

/** Reads one catalogue entry from its row and the scenes that own it. */
function mediaFromRow(row: SqlRow, sceneIds: string[]): StoredMedia {
  const mimeType = stringValue(row, 'mime_type')
  return {
    id: stringValue(row, 'media_id'),
    name: stringValue(row, 'name'),
    kind: mimeType.slice(0, mimeType.indexOf('/')) as MediaKind,
    mimeType,
    size: numberValue(row, 'size_bytes'),
    width: nullableNumber(row, 'width_px'),
    height: nullableNumber(row, 'height_px'),
    url: `/api/media/${stringValue(row, 'storage_key')}`,
    analyzed: numberValue(row, 'analyzed') === 1,
    sceneIds,
  }
}

/** Reads a nullable integer column. */
function nullableNumber(row: SqlRow, key: string): number | null {
  return row[key] == null ? null : numberValue(row, key)
}
