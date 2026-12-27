import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const proxy = { '/api': 'http://127.0.0.1:5187' }
const privatePaths = ['**/.workspace-data/**', '**/.codegraph/**', '**/backend/target/**']
export default defineConfig({
  plugins: [react()],
  server: {
    cors: false,
    proxy,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', ...privatePaths] },
    watch: { ignored: privatePaths },
  },
  preview: { cors: false, proxy },
  build: {
    rolldownOptions: {
      input: ['index.html', 'components.html'],
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'charts',
              test: /node_modules\/(recharts|d3-|victory-vendor|@reduxjs|redux|react-redux|immer|reselect)/,
            },
            {
              name: 'project-composer',
              test: /src\/design-system\/(ProjectComposer|ProjectIcon|ProjectAssistant|ProjectProperties|MilestoneDraft)\.tsx|node_modules\/(react-colorful|colord)\//,
            },
            { name: 'icons', test: /node_modules\/lucide-react\// },
            { name: 'react', test: /node_modules\/(react|react-dom|scheduler)\// },
            { name: 'motion', test: /node_modules\/(framer-motion|motion[^/]*)\// },
          ],
        },
      },
    },
  },
})
