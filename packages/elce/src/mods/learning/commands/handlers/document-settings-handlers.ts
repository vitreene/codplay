import type { AppearanceSettings } from '../../../../config/appearance/appearance-types'
import { resolveAppearance } from '../../../../domain/appearance/appearance-resolver'
import type { LearningTransaction } from '../../units/learning-transaction'
import type { AppearanceProperty, AppearanceTarget } from '../learning-document-command-types'
import type { LearningCommandHandlers } from '../processing/learning-command-handlers'
import { assertTransitionReference } from '../operations/revelation-commands'
import { fail } from '../operations/command-helpers'

/** Adds or omits the optional settings field without emitting an undefined value. */
function withAppearance<T extends Readonly<{ appearance?: AppearanceSettings }>>(entity: T, appearance: AppearanceSettings | undefined): T {
  const { appearance: _previous, ...rest } = entity
  return appearance === undefined ? rest as T : { ...rest, appearance } as T
}

/** Reads the sparse local appearance of one target. */
function readAppearance(transaction: LearningTransaction, target: AppearanceTarget): AppearanceSettings | undefined {
  switch (target.kind) {
    case 'document':
      return transaction.document().appearance
    case 'page':
      if (!transaction.hasPage(target.pageId)) fail(`Page inconnue pour le style : ${target.pageId}`)
      return transaction.page(target.pageId).appearance
    case 'bdc':
      return transaction.bdc(target.bdcId).appearance
  }
}

/** Writes the sparse local appearance of one target, touching only that target's unit. */
function writeAppearance(transaction: LearningTransaction, target: AppearanceTarget, appearance: AppearanceSettings | undefined): void {
  switch (target.kind) {
    case 'document':
      transaction.writeDocument(withAppearance(transaction.document(), appearance))
      return
    case 'page':
      transaction.writePage(withAppearance(transaction.page(target.pageId), appearance))
      return
    case 'bdc':
      transaction.writeBdc(withAppearance(transaction.bdc(target.bdcId), appearance))
      return
  }
}

/** Resolves the density that applies to a target, as the author currently sees it. */
function resolvedDensity(transaction: LearningTransaction, target: AppearanceTarget): string {
  return resolveAppearance(transaction.view().data, target).density.value
}

/** Handles the document-wide settings: name, summary, profile, transitions, appearance and palette. */
export const DOCUMENT_SETTINGS_HANDLERS = {
  'document.rename': (transaction, command) => {
    transaction.writeDocument({ ...transaction.document(), name: command.name })
  },
  'summary.settings.update': (transaction, command) => {
    transaction.writeDocument({ ...transaction.document(), summary: command.summary })
  },
  'profile.definition.update': (transaction, command) => {
    transaction.writeDocument({ ...transaction.document(), profile: command.profile })
  },
  'document.revelation.update': (transaction, command) => {
    assertTransitionReference(command.revelationDefaults.intro)
    assertTransitionReference(command.revelationDefaults.outro)
    transaction.writeDocument({ ...transaction.document(), revelationDefaults: command.revelationDefaults })
  },
  'appearance.palette.color.add': (transaction, command) => {
    if (!/^#[0-9a-f]{6}$/i.test(command.color)) fail(`Couleur personnalisée invalide : ${command.color}`)
    const color = command.color.toLowerCase()
    const document = transaction.document()
    if (document.customAppearanceColors.includes(color)) return
    transaction.writeDocument({ ...document, customAppearanceColors: [...document.customAppearanceColors, color] })
  },
  'appearance.background.set': (transaction, command) => {
    const current = readAppearance(transaction, command.target)
    const leavesTransparent = resolvedDensity(transaction, command.target) === 'none'
    writeAppearance(transaction, command.target, {
      ...current,
      background: command.value,
      ...(leavesTransparent ? { density: 'normal' } : {}),
    })
  },
  'appearance.typography.set': (transaction, command) => {
    writeAppearance(transaction, command.target, {
      ...readAppearance(transaction, command.target),
      headingFontId: command.headingFontId,
      bodyFontId: command.bodyFontId,
    })
  },
  'appearance.property.set': (transaction, command) => {
    const current = readAppearance(transaction, command.target)
    const property: AppearanceProperty = command.property
    const leavesTransparent = property === 'paletteId' && resolvedDensity(transaction, command.target) === 'none'
    writeAppearance(transaction, command.target, {
      ...current,
      [property]: command.value,
      ...(leavesTransparent ? { density: 'normal' } : {}),
    })
  },
  'appearance.property.reset': (transaction, command) => {
    const current = readAppearance(transaction, command.target)
    if (current === undefined || !(command.property in current)) return
    const updated = { ...current } as Record<string, unknown>
    delete updated[command.property]
    writeAppearance(transaction, command.target, Object.keys(updated).length === 0 ? undefined : updated as AppearanceSettings)
  },
} satisfies LearningCommandHandlers
