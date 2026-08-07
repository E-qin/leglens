import type { Landmark, NormalizedLandmark } from '@mediapipe/tasks-vision'

const IDX = {
  leftShoulder: 11,
  rightShoulder: 12,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftFoot: 31,
  rightFoot: 32,
} as const

export type RiskLevel = 'low' | 'medium' | 'high'

export type LegAnalysis = {
  riskScore: number
  riskLevel: RiskLevel
  confidence: number
  suggestedCorrection: number
  stretchFactor: number
  visualLegTorsoRatio: number
  anatomicalLegTorsoRatio: number
  evidence: string[]
  limitations: string[]
  roi: {
    top: number
    bottom: number
    centerTop: number
    centerBottom: number
    width: number
  }
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function distance2d(a: NormalizedLandmark, b: NormalizedLandmark, width: number, height: number) {
  return Math.hypot((a.x - b.x) * width, (a.y - b.y) * height)
}

function distance3d(a: Landmark, b: Landmark) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

function average(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
}

function visibility(point: NormalizedLandmark) {
  return point.visibility ?? 1
}

function midpoint(a: NormalizedLandmark, b: NormalizedLandmark) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

export function analyzeLegGeometry(
  landmarks: NormalizedLandmark[],
  world: Landmark[],
  width: number,
  height: number,
): LegAnalysis {
  const leftLeg2d =
    distance2d(landmarks[IDX.leftHip], landmarks[IDX.leftKnee], width, height) +
    distance2d(landmarks[IDX.leftKnee], landmarks[IDX.leftAnkle], width, height)
  const rightLeg2d =
    distance2d(landmarks[IDX.rightHip], landmarks[IDX.rightKnee], width, height) +
    distance2d(landmarks[IDX.rightKnee], landmarks[IDX.rightAnkle], width, height)
  const torso2d = average([
    distance2d(landmarks[IDX.leftShoulder], landmarks[IDX.leftHip], width, height),
    distance2d(landmarks[IDX.rightShoulder], landmarks[IDX.rightHip], width, height),
  ])
  const hipWidth2d = distance2d(landmarks[IDX.leftHip], landmarks[IDX.rightHip], width, height)

  const leftLegWorld =
    distance3d(world[IDX.leftHip], world[IDX.leftKnee]) +
    distance3d(world[IDX.leftKnee], world[IDX.leftAnkle])
  const rightLegWorld =
    distance3d(world[IDX.rightHip], world[IDX.rightKnee]) +
    distance3d(world[IDX.rightKnee], world[IDX.rightAnkle])
  const torsoWorld = average([
    distance3d(world[IDX.leftShoulder], world[IDX.leftHip]),
    distance3d(world[IDX.rightShoulder], world[IDX.rightHip]),
  ])
  const hipWidthWorld = distance3d(world[IDX.leftHip], world[IDX.rightHip])

  const leg2d = average([leftLeg2d, rightLeg2d])
  const legWorld = average([leftLegWorld, rightLegWorld])
  const visualLegTorsoRatio = leg2d / Math.max(torso2d, 1)
  const anatomicalLegTorsoRatio = legWorld / Math.max(torsoWorld, 0.001)
  const torsoFactor = visualLegTorsoRatio / Math.max(anatomicalLegTorsoRatio, 0.001)
  const hipFactor =
    (leg2d / Math.max(hipWidth2d, 1)) /
    Math.max(legWorld / Math.max(hipWidthWorld, 0.001), 0.001)
  const stretchFactor = clamp(torsoFactor * 0.72 + hipFactor * 0.28, 0.72, 1.45)

  const keyIndices = Object.values(IDX)
  const confidence = Math.round(
    clamp(average(keyIndices.map((index) => visibility(landmarks[index]))) * 100, 0, 100),
  )
  const bilateralMismatch =
    Math.abs(leftLeg2d - rightLeg2d) / Math.max(average([leftLeg2d, rightLeg2d]), 1)
  // Synthetic calibration v0.2: MediaPipe world landmarks partially follow a
  // 2D warp, so a visibly strong lower-body stretch can leave only a 5-8%
  // 2D/world residual. Keep a small dead zone, then map 1.5-9% residual to the
  // full risk range. This is an MVP calibration, not a population threshold.
  const rawRisk = clamp(((stretchFactor - 1.015) / 0.075) * 100, 0, 100)
  const qualityPenalty = clamp((confidence - 40) / 45, 0.35, 1)
  const posePenalty = clamp(1 - bilateralMismatch * 0.85, 0.55, 1)
  const riskScore = Math.round(rawRisk * qualityPenalty * posePenalty)
  const riskLevel: RiskLevel = riskScore >= 64 ? 'high' : riskScore >= 34 ? 'medium' : 'low'
  const suggestedCorrection = Math.round(
    clamp((1 - 1 / Math.max(stretchFactor, 1)) * 100, 0, 18),
  )

  const hips = midpoint(landmarks[IDX.leftHip], landmarks[IDX.rightHip])
  const ankles = midpoint(landmarks[IDX.leftAnkle], landmarks[IDX.rightAnkle])
  const feetY = Math.max(
    landmarks[IDX.leftHeel].y,
    landmarks[IDX.rightHeel].y,
    landmarks[IDX.leftFoot].y,
    landmarks[IDX.rightFoot].y,
    ankles.y,
  )
  const lateralPoints = [
    landmarks[IDX.leftHip],
    landmarks[IDX.rightHip],
    landmarks[IDX.leftKnee],
    landmarks[IDX.rightKnee],
    landmarks[IDX.leftAnkle],
    landmarks[IDX.rightAnkle],
  ]
  const maxLateral = Math.max(...lateralPoints.map((point) => Math.abs(point.x - hips.x)))
  const roiWidth = clamp(maxLateral * 2 + 0.22, 0.3, 0.72)

  const evidence = [
    `二维腿躯比 ${visualLegTorsoRatio.toFixed(2)}，人体三维先验腿躯比 ${anatomicalLegTorsoRatio.toFixed(2)}`,
    `二维/三维比例偏移 ${(stretchFactor * 100 - 100).toFixed(1)}%`,
    `关键点可见度 ${confidence}%${bilateralMismatch > 0.2 ? '，左右腿遮挡或姿态差异较大' : ''}`,
  ]

  return {
    riskScore,
    riskLevel,
    confidence,
    suggestedCorrection,
    stretchFactor,
    visualLegTorsoRatio,
    anatomicalLegTorsoRatio,
    evidence,
    limitations: [
      '单张成片没有原图，结论是几何风险估计，不是事实鉴定。',
      '广角透视、低机位、舞蹈动作和天生比例都可能造成误报。',
      '还原是受关键点约束的逆向形变，不能恢复已经被裁剪或生成的像素。',
    ],
    roi: {
      top: clamp(hips.y - 0.025, 0.08, 0.84),
      bottom: clamp(feetY + 0.018, hips.y + 0.1, 0.98),
      centerTop: clamp(hips.x, 0, 1),
      centerBottom: clamp(ankles.x, 0, 1),
      width: roiWidth,
    },
  }
}
