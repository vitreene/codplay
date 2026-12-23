import type { Actor } from 'xstate'
import type { ScormVersion } from '@codplay/sighty-scorm'
import { downloadExportBlob } from '../../../core/export/browser-download'
import { downloadQuizHuntSightyPackage, requestQuizHuntSightyPackage } from '../persistence/quiz-hunt-sighty-export-client'
import { requestQuizHuntScormPackage } from '../persistence/quiz-hunt-scorm-export-client'
import type { createQuizHuntControllerMachine } from './quiz-hunt-controller'

/** Reports the state of the requested package to the project view. */
interface QuizHuntExportView {
  readonly exportBusy: boolean
  readonly exportKind: 'sighty' | 'scorm' | null
  readonly exportError: string | null
  readonly exportNotice: string | null
}

/** Owns Quiz Hunt package requests and their status for the current editor. */
class QuizHuntExportFacade {
  /** Status published to the project's export controls. */
  private status: QuizHuntExportView = { exportBusy: false, exportKind: null, exportError: null, exportNotice: null }

  /** Owns the Quiz Hunt snapshot read at the beginning of each export. */
  private readonly controller: Actor<ReturnType<typeof createQuizHuntControllerMachine>>
  /** Publishes changes to the status displayed by the authoring view. */
  private readonly notify: () => void

  /** Receives the Quiz Hunt actor and the notification callback for changed export status. */
  public constructor(
    controller: Actor<ReturnType<typeof createQuizHuntControllerMachine>>,
    notify: () => void,
  ) {
    this.controller = controller
    this.notify = notify
  }

  /** Provides the progress and outcome displayed by the export controls. */
  public get view(): QuizHuntExportView { return this.status }

  /** Builds and downloads a Sighty archive from the selected project. */
  public exportSighty(): void { void this.exportPackage(null) }

  /** Packages the same Sighty archive as a single SCO. */
  public exportScorm(version: ScormVersion): void { void this.exportPackage(version) }

  /** Captures the active source once, downloads the requested package, and publishes its outcome. */
  private async exportPackage(version: ScormVersion | null): Promise<void> {
    const context = this.controller.getSnapshot().context
    if (this.status.exportBusy || context.activeProject === null || context.projectStatus !== 'active' || context.editAccess !== 'active') return
    const document = context.units.view()
    const kind = version === null ? 'sighty' : 'scorm'
    this.status = { exportBusy: true, exportKind: kind, exportError: null, exportNotice: null }
    this.notify()
    try {
      const sighty = await requestQuizHuntSightyPackage(document, context.mediaSources)
      if (version === null) {
        const filename = downloadQuizHuntSightyPackage(sighty, document.name)
        this.status = { ...this.status, exportNotice: `Téléchargement de « ${filename} » démarré.` }
      } else {
        const scorm = await requestQuizHuntScormPackage(sighty, document.name, version)
        const filename = downloadExportBlob(scorm.archive, scorm.filename, 'elce-scorm-export-download')
        this.status = { ...this.status, exportNotice: `Téléchargement du package monoSCO « ${filename} » démarré.` }
      }
    } catch (error) {
      const exportError = error instanceof Error ? error.message : version === null
        ? 'L’export du scénario Quiz Hunt a échoué.'
        : 'L’export SCORM Quiz Hunt a échoué.'
      this.status = { ...this.status, exportError }
    } finally {
      this.status = { ...this.status, exportBusy: false, exportKind: null }
      this.notify()
    }
  }
}

/** Creates the Quiz Hunt author's package actions. */
export function createQuizHuntExportFacade(controller: Actor<ReturnType<typeof createQuizHuntControllerMachine>>, notify: () => void) {
  return new QuizHuntExportFacade(controller, notify)
}
