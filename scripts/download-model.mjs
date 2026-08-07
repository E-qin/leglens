import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync } from 'node:fs'
import { get } from 'node:https'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
const EXPECTED_SHA256 = '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const destination = join(root, 'public', 'models', 'pose_landmarker_lite.task')
const temporary = `${destination}.download`

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function verify(path) {
  const actual = sha256(path)
  if (actual !== EXPECTED_SHA256) {
    throw new Error(`Model checksum mismatch: expected ${EXPECTED_SHA256}, got ${actual}`)
  }
}

if (existsSync(destination)) {
  verify(destination)
  console.log('[LegLens] pose model already present and verified')
  process.exit(0)
}

mkdirSync(dirname(destination), { recursive: true })
console.log(`[LegLens] downloading official MediaPipe model from ${MODEL_URL}`)

const download = (url) => new Promise((resolve, reject) => {
  get(url, (response) => {
    if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
      response.resume()
      download(new URL(response.headers.location, url).toString()).then(resolve, reject)
      return
    }
    if (response.statusCode !== 200) {
      response.resume()
      reject(new Error(`Model download failed with HTTP ${response.statusCode}`))
      return
    }
    const output = createWriteStream(temporary)
    response.pipe(output)
    output.on('finish', () => output.close(resolve))
    output.on('error', reject)
  }).on('error', reject)
})

try {
  await download(MODEL_URL)
  verify(temporary)
  renameSync(temporary, destination)
  console.log('[LegLens] model downloaded and checksum verified')
} catch (error) {
  if (existsSync(temporary)) unlinkSync(temporary)
  throw error
}
