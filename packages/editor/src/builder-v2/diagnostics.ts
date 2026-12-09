/** Builder diagnostics: a blocking error, a warning, and the failure that lets no partial scene escape. */
import type { BuildSceneV2Failure, BuilderDiagnostic } from './types'

/** Creates one blocking diagnostic. */
export function error(code: string, message: string, context?: Readonly<Record<string, unknown>>): BuilderDiagnostic {
  return { level: 'error', code, message, ...(context === undefined ? {} : { context }) }
}

/** Creates one non-blocking diagnostic. */
export function warning(code: string, message: string, context?: Readonly<Record<string, unknown>>): BuilderDiagnostic {
  return { level: 'warning', code, message, ...(context === undefined ? {} : { context }) }
}

/** Keeps the failure branch explicit and guarantees that no partial scene escapes. */
export function failure(diagnostics: readonly BuilderDiagnostic[]): BuildSceneV2Failure {
  return { ok: false, diagnostics }
}
