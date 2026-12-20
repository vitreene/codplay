import { on, unsafeHTML, type Handle, type RemixNode } from 'remix/component'
import './media-bin.css'
import { MEDIA_BIN_SCOPE } from '../config/media-defaults'
import { mediaBinGroups } from './media-bin-view'
import type { MediaCatalogue } from './media-catalogue'
import { MEDIA_ACCEPT, MEDIA_DRAG_TYPE, PLACEABLE_MEDIA_KINDS, SOUND_DRAG_TYPE } from './media-config'
import { iconSvg } from '../../ui/icons'
import type { StoredMedia } from './media-types'

type MediaBinProps = Readonly<{
  catalogue: MediaCatalogue
  /** Scene that receives the imports; null while no scene is loaded. */
  sceneId: string | null
}>

/** The media of the project: import by field or by dropping files, and a list to drag onto the scene. */
export function MediaBin(handle: Handle<MediaBinProps>) {
  const stop = handle.props.catalogue.subscribe(() => void handle.update())
  handle.signal.addEventListener('abort', stop, { once: true })

  /** Imports files into the current scene. */
  const importFiles = (files: readonly File[]): void => {
    const { catalogue, sceneId } = handle.props
    if (sceneId !== null && files.length > 0) void catalogue.importFiles(sceneId, files)
  }

  return () => {
    const { catalogue, sceneId } = handle.props
    const { media, pending, errors, loadError } = catalogue.getState()
    return <div id="editor-media-bin" className="editor-media-bin">
      <label
        id="editor-media-import-drop"
        className="editor-media-import"
        title="Choisir ou déposer des fichiers"
        mix={[
          on<HTMLLabelElement, 'dragover'>('dragover', (event) => {
            if (sceneId !== null && event.dataTransfer !== null && Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault()
          }),
          on<HTMLLabelElement, 'drop'>('drop', (event) => {
            event.preventDefault()
            importFiles(Array.from(event.dataTransfer?.files ?? []))
          }),
        ]}
      >
        <input
          id="editor-media-import-file"
          className="editor-media-import__field"
          type="file"
          multiple={true}
          accept={MEDIA_ACCEPT}
          disabled={sceneId === null}
          mix={on<HTMLInputElement, 'change'>('change', (event) => {
            importFiles(Array.from(event.currentTarget.files ?? []))
            event.currentTarget.value = ''
          })}
        />
        <span className="editor-media-import__icon" aria-hidden="true" innerHTML={unsafeHTML(iconSvg('upload'))} />
        <span id="editor-media-import-label">Importer des médias</span>
      </label>
      {loadError !== null && <p id="editor-media-load-error" className="editor-media-problem" role="alert">{loadError}</p>}
      {pending.map((name, index) => <div id={`editor-media-pending-${index}`} key={`${name}-${index}`} className="editor-media-pending" role="status">
        <span className="editor-media-pending__name">Import de {name}</span>
      </div>)}
      {errors.length > 0 && <div id="editor-media-errors" className="editor-media-problem" role="alert">
        <ul id="editor-media-errors-list">
          {errors.map((error, index) => <li id={`editor-media-error-${index}`} key={`${error.name}-${index}`}>{error.message}</li>)}
        </ul>
        <button
          id="editor-media-errors-close"
          type="button"
          className="editor-media-problem__close"
          mix={on('click', () => catalogue.clearErrors())}
        >Fermer</button>
      </div>}
      {mediaBinGroups(media, sceneId, MEDIA_BIN_SCOPE).map((group) => <section id={`editor-media-group-${group.kind}`} key={group.kind} className="editor-media-group">
        <div className="editor-media-group__header">
          <h3 id={`editor-media-group-${group.kind}-title`} className="ui-section-title">{group.title}</h3>
          <span id={`editor-media-group-${group.kind}-count`} className="editor-media-group__count">{group.media.length}</span>
        </div>
        <ul id={`editor-media-group-${group.kind}-list`} className="editor-media-list">
          {group.media.map((item) => mediaRow(item, catalogue.isMissing(item)))}
        </ul>
      </section>)}
    </div>
  }
}

/** The size of an image as the list shows it: its pixels, or `SVG` for a drawing; nothing when unknown. */
function mediaMeta(item: StoredMedia): string {
  if (item.mimeType === 'image/svg+xml') return 'SVG'
  if (item.kind === 'image' && item.width !== null && item.height !== null) return `${item.width} × ${item.height}`
  return ''
}

/** One media of the list: its thumbnail and name, to drag onto the scene, or onto the master track for a sound. */
function mediaRow(item: StoredMedia, missing: boolean): RemixNode {
  const placeable = PLACEABLE_MEDIA_KINDS.includes(item.kind)
  return <li
    id={`editor-media-item-${item.id}`}
    key={item.id}
    className={missing ? 'editor-media-item editor-media-item--missing' : 'editor-media-item'}
    draggable={placeable || item.kind === 'audio'}
    title={item.name}
    mix={on<HTMLLIElement, 'dragstart'>('dragstart', (event) => {
      if (event.dataTransfer === null) return
      event.dataTransfer.setData(item.kind === 'audio' ? SOUND_DRAG_TYPE : MEDIA_DRAG_TYPE, item.id)
      event.dataTransfer.effectAllowed = 'copy'
    })}
  >
    {item.kind === 'image' && <img id={`editor-media-thumb-${item.id}`} className="editor-media-item__thumb" src={item.url} alt="" loading="lazy" draggable={false} />}
    {item.kind === 'video' && <video id={`editor-media-thumb-${item.id}`} className="editor-media-item__thumb" src={item.url} preload="metadata" muted={true} draggable={false} />}
    {item.kind === 'audio' && <svg id={`editor-media-thumb-${item.id}`} className="editor-media-item__thumb" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
    </svg>}
    <span id={`editor-media-name-${item.id}`} className="editor-media-item__name">{item.name}</span>
    {missing && <span id={`editor-media-state-${item.id}`} className="editor-media-item__state">Fichier absent</span>}
    {mediaMeta(item) !== '' && <span id={`editor-media-meta-${item.id}`} className="editor-media-item__meta">{mediaMeta(item)}</span>}
  </li>
}
