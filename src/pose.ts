import {
  FilesetResolver,
  PoseLandmarker,
  type Landmark,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision'

export type PoseFrame = {
  landmarks: NormalizedLandmark[]
  worldLandmarks: Landmark[]
  delegate: 'GPU' | 'CPU'
}

let landmarkerPromise: Promise<{ landmarker: PoseLandmarker; delegate: 'GPU' | 'CPU' }> | null = null
let videoLandmarkerPromise: Promise<{ landmarker: PoseLandmarker; delegate: 'GPU' | 'CPU' }> | null = null
let videoTimestampEpoch = 0
let lastVideoTimestamp = -1

async function createLandmarker() {
  // MediaPipe injects its loader script dynamically. Keep model and WASM
  // paths relative so the app also works below a subpath (for example Pages).
  const vision = await FilesetResolver.forVisionTasks('./wasm')
  const common = {
    baseOptions: { modelAssetPath: './models/pose_landmarker_lite.task' },
    runningMode: 'IMAGE' as const,
    numPoses: 1,
    minPoseDetectionConfidence: 0.55,
    minPosePresenceConfidence: 0.55,
    minTrackingConfidence: 0.55,
    outputSegmentationMasks: false,
  }

  try {
    const landmarker = await PoseLandmarker.createFromOptions(vision, {
      ...common,
      baseOptions: { ...common.baseOptions, delegate: 'GPU' },
    })
    return { landmarker, delegate: 'GPU' as const }
  } catch {
    const landmarker = await PoseLandmarker.createFromOptions(vision, {
      ...common,
      baseOptions: { ...common.baseOptions, delegate: 'CPU' },
    })
    return { landmarker, delegate: 'CPU' as const }
  }
}

export async function detectPose(image: HTMLImageElement): Promise<PoseFrame> {
  landmarkerPromise ??= createLandmarker()
  const { landmarker, delegate } = await landmarkerPromise
  const result = landmarker.detect(image)

  try {
    if (!result.landmarks[0] || !result.worldLandmarks[0]) {
      throw new Error('没有识别到完整人体，请换一张包含头、髋、膝、脚踝的全身照。')
    }
    return {
      landmarks: result.landmarks[0].map((point) => ({ ...point })),
      worldLandmarks: result.worldLandmarks[0].map((point) => ({ ...point })),
      delegate,
    }
  } finally {
    result.close()
  }
}

async function createVideoLandmarker() {
  const vision = await FilesetResolver.forVisionTasks('./wasm')
  const common = {
    baseOptions: { modelAssetPath: './models/pose_landmarker_lite.task' },
    runningMode: 'VIDEO' as const,
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputSegmentationMasks: false,
  }
  try {
    const landmarker = await PoseLandmarker.createFromOptions(vision, {
      ...common,
      baseOptions: { ...common.baseOptions, delegate: 'GPU' },
    })
    return { landmarker, delegate: 'GPU' as const }
  } catch {
    const landmarker = await PoseLandmarker.createFromOptions(vision, {
      ...common,
      baseOptions: { ...common.baseOptions, delegate: 'CPU' },
    })
    return { landmarker, delegate: 'CPU' as const }
  }
}

export async function detectVideoPose(video: HTMLVideoElement, timestampMs: number): Promise<PoseFrame | null> {
  videoLandmarkerPromise ??= createVideoLandmarker()
  const { landmarker, delegate } = await videoLandmarkerPromise
  const absoluteTimestamp = videoTimestampEpoch + timestampMs
  lastVideoTimestamp = absoluteTimestamp
  const result = landmarker.detectForVideo(video, absoluteTimestamp)
  try {
    if (!result.landmarks[0] || !result.worldLandmarks[0]) return null
    return {
      landmarks: result.landmarks[0].map((point) => ({ ...point })),
      worldLandmarks: result.worldLandmarks[0].map((point) => ({ ...point })),
      delegate,
    }
  } finally {
    result.close()
  }
}

export function beginVideoPoseSession() {
  // VIDEO mode requires monotonically increasing timestamps even when a new
  // file starts again at t=0. Advance an internal epoch between files.
  videoTimestampEpoch = lastVideoTimestamp < 0 ? 0 : lastVideoTimestamp + 1000
}
