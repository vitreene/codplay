import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const packageDirectory = import.meta.dirname

export default defineConfig({
  publicDir: resolve(packageDirectory, 'src/assets'),
  server: {
    port: 5175,
  },
  resolve: {
    alias: [
      { find: /^codplay\/(.*)/, replacement: resolve(packageDirectory, '../codplay/src/$1') },
      { find: 'codplay', replacement: resolve(packageDirectory, '../codplay/src/index.ts') },
      { find: /^ace\/(.*)/, replacement: resolve(packageDirectory, '../codplay/src/ace/$1') },
      { find: 'ace', replacement: resolve(packageDirectory, '../codplay/src/ace/index.ts') },
      { find: '@codplay/audio-capture', replacement: resolve(packageDirectory, '../authoring/audio-capture/src/index.ts') },
      { find: '@codplay/capsule-automation', replacement: resolve(packageDirectory, '../authoring/capsule-automation/src/index.ts') },
      { find: '@codplay/exclusive-sync', replacement: resolve(packageDirectory, '../authoring/exclusive-sync/src/index.ts') },
      { find: '@codplay/story/rive-talking-avatar', replacement: resolve(packageDirectory, '../authoring/story/rive-talking-avatar/index.ts') },
      { find: '@codplay/remote/remote', replacement: resolve(packageDirectory, '../authoring/remote/src/remote.ts') },
      { find: '@codplay/sighty', replacement: resolve(packageDirectory, '../sighty/src/index.ts') },
      { find: /^@codplay\/sighty-scorm$/, replacement: resolve(packageDirectory, '../sighty-scorm/src/index.ts') },
      { find: '@codplay/sighty-scorm/session', replacement: resolve(packageDirectory, '../sighty-scorm/src/scorm-session.ts') },
      { find: '@codplay/sighty-scorm/limits', replacement: resolve(packageDirectory, '../sighty-scorm/src/scorm-data-limits.ts') },
      { find: /^@codplay\/component-v2\/(.*)/, replacement: resolve(packageDirectory, '../authoring/component-v2/src/$1') },
      { find: '@codplay/component-v2', replacement: resolve(packageDirectory, '../authoring/component-v2/src/index.ts') },
    ],
  },
})
