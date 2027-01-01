import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'illustrations', test: /\.svg\?raw$/ }] },
      },
    },
  },
  server: {
    fs: {
      allow: [
        '.',
        '../node_modules',
        '../src/design-system',
        '../src/components.css',
        '../src/recordPreview.ts',
        '../public/Inter-LICENSE.txt',
        '../public/span-180.png',
        '../public/InterVariable.woff2',
      ],
    },
  },
})
