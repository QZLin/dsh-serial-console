import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: [
      {
        // In DSH 0.3.x, the package root exports the empty Host `apply()`, while
        // the React primitives live in `src/client/index.ts` (browser bundles
        // still require `@deepseek-ai/dsh-client-ui-primitives` via the loader).
        find: /^@deepseek-ai\/dsh-client-ui-primitives$/,
        replacement: fileURLToPath(
          new URL('./node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/index.ts', import.meta.url),
        ),
      },
    ],
  },
  test: {
    server: {
      deps: {
        // The published UI package imports CSS modules; let Vite process them.
        inline: ['@deepseek-ai/dsh-client-ui-primitives'],
      },
    },
  },
})
