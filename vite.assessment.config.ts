import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Only these three outputs are served by the relay. Never copy the workspace public directory.
export default defineConfig({
  plugins: [react()],
  publicDir: false,
  resolve: {
    alias: { '/InterVariable.woff2': '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2' },
  },
  build: {
    outDir: 'backend/target/assessment',
    assetsInlineLimit: 200000,
    rolldownOptions: {
      input: 'assessment.html',
      output: { codeSplitting: false, entryFileNames: 'assessment.js', assetFileNames: 'assessment.[ext]' },
    },
  },
})
