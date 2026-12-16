export type LearningTheme = Readonly<{ id: string; name: string; sourcePath?: string }>
export type LearningThemeSettings = Readonly<{
  assignedThemeIds: readonly string[]
  activeThemeIds: readonly string[]
}>
