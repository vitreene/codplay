import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    // The authoring packages that draw with Remix components use the copy of the editor, not another one of the workspace.
    dedupe: ['remix'],
    alias: [
      { find: /^ace\/(.*)/, replacement: resolve(__dirname, '../codplay/src/ace/$1') },
      { find: 'ace', replacement: resolve(__dirname, '../codplay/src/ace/index.ts') },
      { find: /^codplay\/(.*)/, replacement: resolve(__dirname, '../codplay/src/$1') },
      { find: 'codplay', replacement: resolve(__dirname, '../codplay/src/index.ts') },
      { find: '@codplay/selection-frame/v2', replacement: resolve(__dirname, '../authoring/selection-frame/src/v2.ts') },
      { find: /^@codplay\/selection-frame\/(.*)/, replacement: resolve(__dirname, '../authoring/selection-frame/src/$1') },
      { find: '@codplay/capsule-automation', replacement: resolve(__dirname, '../authoring/capsule-automation/src/index.ts') },
      { find: '@codplay/scene-factory', replacement: resolve(__dirname, '../authoring/scene-factory/src/index.ts') },
      { find: '@codplay/text-auto-size', replacement: resolve(__dirname, '../authoring/text-auto-size/src/index.ts') },
      { find: '@codplay/story-graph', replacement: resolve(__dirname, '../authoring/story-graph/src/index.ts') },
      { find: '@codplay/takes', replacement: resolve(__dirname, '../authoring/takes/src/index.ts') },
    ],
  },
  test: {
    include: ['tests/**/*.spec.ts'],
  },
})
