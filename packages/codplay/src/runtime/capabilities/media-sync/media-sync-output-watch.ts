import { DiagnosticCollector, type DiagnosticOutput } from '../../../diagnostics'

/** Code of the warning published when a sound does not start. */
export const SOUND_OUTPUT_BLOCKED_CODE = 'RUNTIME_SOUND_OUTPUT_BLOCKED'

const SOUND_OUTPUT_BLOCKED_MESSAGE = 'The sound did not start: the browser blocks audio until the page receives a user gesture. The sequence continues on its internal clock.'

/**
 * Tells once per episode that a sound does not start. A browser starts audio only after a
 * user gesture; once the sound gave up waiting for it, the scene runs on its own clock and
 * this explains why nothing is heard.
 */
export class OutputWatch {
  private readonly output: DiagnosticOutput | undefined
  private reported = false

  /** Creates the watch; the warning goes to the player's output, or to the console by default. */
  constructor(output: DiagnosticOutput | undefined) {
    this.output = output
  }

  /** Observes one sync pass: `waiting` tells whether a sound gave up waiting for its audio output. */
  observe(waiting: boolean): void {
    if (!waiting) {
      this.reported = false
      return
    }
    if (this.reported) return
    this.reported = true
    new DiagnosticCollector({ output: this.output }).warning(SOUND_OUTPUT_BLOCKED_CODE, SOUND_OUTPUT_BLOCKED_MESSAGE)
  }
}
