import type { MediaId } from '../../../core/document/content-document-types'
import type { LearningDocument } from '../document/learning-document'
import type { ScormVersion } from '../../../scorm/scorm-types'
import {
  downloadLearningSightyPackage,
  requestLearningSightyPackage,
} from '../persistence/learning-sighty-export-client'
import {
  downloadLearningScormPackage,
  requestLearningScormPackage,
} from '../persistence/learning-scorm-export-client'

export interface LearningExportView {
  readonly busy: boolean
  readonly kind: 'sighty' | 'scorm' | null
  readonly error: string | null
  readonly notice: string | null
}

/** Owns export progress and results while reusing the existing package clients. */
export class LearningExportFacade {
  /** Notifies the workspace when export status changes. */
  private readonly onChange: () => void
  /** Tracks an export that has not finished yet. */
  private busyValue = false
  /** Identifies the package being built for the active export. */
  private kindValue: LearningExportView['kind'] = null
  /** Failure message for the last export. */
  private errorValue: string | null = null
  /** Download confirmation for the last export. */
  private noticeValue: string | null = null

  /** Binds workspace notifications for the export lifecycle. */
  public constructor(onChange: () => void) {
    this.onChange = onChange
  }

  /** Returns the current export state for the workspace controls. */
  public getView(): LearningExportView {
    return {
      busy: this.busyValue,
      kind: this.kindValue,
      error: this.errorValue,
      notice: this.noticeValue,
    }
  }

  /** Exports the current Learning snapshot as a downloadable Sighty package. */
  public exportSighty(document: LearningDocument, mediaSources: Readonly<Record<MediaId, string>>): void {
    if (this.busyValue) return
    this.start('sighty')
    void (async () => {
      try {
        const packageBlob = await requestLearningSightyPackage(document, mediaSources)
        const filename = downloadLearningSightyPackage(packageBlob, document.data.name)
        this.noticeValue = `Téléchargement de « ${filename} » démarré.`
      } catch (cause: unknown) {
        this.errorValue = cause instanceof Error ? cause.message : 'L’export du scénario Elcé a échoué.'
      } finally {
        this.finish()
      }
    })()
  }

  /** Builds and downloads a SCORM archive from the same project snapshot. */
  public exportScorm(
    document: LearningDocument,
    mediaSources: Readonly<Record<MediaId, string>>,
    version: ScormVersion,
    monoSco: boolean,
  ): void {
    if (this.busyValue) return
    this.start('scorm')
    void (async () => {
      try {
        const sightyPackage = await requestLearningSightyPackage(document, mediaSources)
        const scormPackage = await requestLearningScormPackage(sightyPackage, document.data.name, version, monoSco)
        const filename = downloadLearningScormPackage(scormPackage.archive, scormPackage.filename)
        this.noticeValue = monoSco
          ? `Téléchargement de « ${filename} » démarré. Extrayez cette archive pour importer séparément les packages SCORM qu’elle contient.`
          : `Téléchargement de « ${filename} » démarré.`
      } catch (cause: unknown) {
        this.errorValue = cause instanceof Error ? cause.message : 'L’export SCORM du scénario Elcé a échoué.'
      } finally {
        this.finish()
      }
    })()
  }

  /** Marks one export as active and clears the previous result. */
  private start(kind: NonNullable<LearningExportView['kind']>): void {
    this.busyValue = true
    this.kindValue = kind
    this.errorValue = null
    this.noticeValue = null
    this.onChange()
  }

  /** Publishes the finished export result while keeping it available to the view. */
  private finish(): void {
    this.busyValue = false
    this.kindValue = null
    this.onChange()
  }
}

/** Creates the export owner for a mounted Learning project view. */
export function createLearningExportFacade(onChange: () => void): LearningExportFacade {
  return new LearningExportFacade(onChange)
}
