import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: [
      { find: '@codplay/capsule-automation', replacement: resolve(__dirname, '../capsule-automation/src/index.ts') },
    ],
  },
  test: {
    include: ['tests/**/*.spec.ts'],
    // Tests of the obsolete V1 selection frame, kept on disk until its removal (see tsconfig.json).
    exclude: [
      'tests/adapters.spec.ts',
      'tests/flex-anchor-tool.spec.ts',
      'tests/machine.spec.ts',
      'tests/overlay-pose.spec.ts',
      'tests/selection-frame.spec.ts',
      'tests/tracked-session.spec.ts',
      'tests/zone-editor-gestures.spec.ts',
      'tests/zone-editor.spec.ts',
    ],
  },
})
