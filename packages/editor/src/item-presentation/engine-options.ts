import type { CodPlayEngineOptions } from 'codplay'

/**
 * Editor items are CodPlay's native components as they are (`tag`, `img`, `media`, `list`): one
 * item, one element, whose root is the perso's root. The Builder adapts the state (placement
 * classes, identity attributes, border-box geometry); nothing is wrapped around the native root.
 */
export const EDITOR_ENGINE_OPTIONS = {} satisfies CodPlayEngineOptions
