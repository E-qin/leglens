import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const wasmSource = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm')
const wasmTarget = join(root, 'public', 'wasm')
const model = join(root, 'public', 'models', 'pose_landmarker_lite.task')

if (!existsSync(wasmSource)) {
  throw new Error('MediaPipe WASM assets are missing. Run npm install first.')
}
if (!existsSync(model)) {
  throw new Error('Pose model is missing. Run npm run download:model first.')
}

mkdirSync(wasmTarget, { recursive: true })
for (const file of readdirSync(wasmSource)) {
  cpSync(join(wasmSource, file), join(wasmTarget, file))
}

console.log('[LegLens] local MediaPipe assets are ready')
