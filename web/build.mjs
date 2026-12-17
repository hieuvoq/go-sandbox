import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'

await mkdir('web/dist', { recursive: true })
await build({
  entryPoints: { app: 'web/src/app.js', worker: 'monaco-editor/esm/vs/editor/editor.worker.js' },
  bundle: true,
  minify: true,
  outdir: 'web/dist',
  target: 'es2022',
  format: 'esm',
  loader: { '.ttf': 'file', '.woff2': 'file' },
  legalComments: 'eof',
})
await copyFile('index.html', 'web/dist/index.html')
