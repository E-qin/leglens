import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { analyzeLegGeometry, type LegAnalysis, type RiskLevel } from './analysis'
import { beginVideoPoseSession, detectVideoPose } from './pose'

export type VideoSample = {
  time: number
  analysis: LegAnalysis
  landmarks: NormalizedLandmark[]
}

export type VideoSummary = {
  riskScore: number
  riskLevel: RiskLevel
  confidence: number
  suspiciousShare: number
  suggestedCorrection: number
  sampledFrames: number
  delegate: 'GPU' | 'CPU'
}

export type VideoAnalysisResult = {
  samples: VideoSample[]
  summary: VideoSummary
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function quantile(values: number[], q: number) {
  const sorted = [...values].sort((a, b) => a - b)
  if (!sorted.length) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))]
}

function seek(video: HTMLVideoElement, time: number) {
  return new Promise<void>((resolve, reject) => {
    if (Math.abs(video.currentTime - time) < 0.008) {
      resolve()
      return
    }
    const timer = window.setTimeout(() => reject(new Error('视频抽帧超时，请换一个编码格式重试。')), 8000)
    video.addEventListener('seeked', () => {
      window.clearTimeout(timer)
      resolve()
    }, { once: true })
    video.currentTime = time
  })
}

export async function analyzeVideo(
  video: HTMLVideoElement,
  onProgress: (done: number, total: number) => void,
): Promise<VideoAnalysisResult> {
  const duration = video.duration
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('无法读取视频时长。')
  const total = clamp(Math.ceil(duration * 2), 10, 48)
  const times = Array.from({ length: total }, (_, index) =>
    Math.min(Math.max(0.001, (duration * index) / Math.max(total - 1, 1)), Math.max(0.001, duration - 0.035)),
  )
  const samples: VideoSample[] = []
  let delegate: 'GPU' | 'CPU' = 'CPU'

  video.pause()
  beginVideoPoseSession()
  for (let index = 0; index < times.length; index += 1) {
    const time = times[index]
    await seek(video, time)
    const pose = await detectVideoPose(video, Math.round(time * 1000) + index)
    if (pose) {
      delegate = pose.delegate
      samples.push({
        time,
        landmarks: pose.landmarks,
        analysis: analyzeLegGeometry(pose.landmarks, pose.worldLandmarks, video.videoWidth, video.videoHeight),
      })
    }
    onProgress(index + 1, total)
  }
  await seek(video, 0)

  if (samples.length < Math.min(5, total / 2)) {
    throw new Error('有效全身帧太少。请使用人物大部分时间完整露出肩、髋、膝和脚踝的视频。')
  }

  const risks = samples.map((sample) => sample.analysis.riskScore)
  const corrections = samples.map((sample) => sample.analysis.suggestedCorrection)
  const confidences = samples.map((sample) => sample.analysis.confidence)
  const p80 = quantile(risks, 0.8)
  const median = quantile(risks, 0.5)
  const riskScore = Math.round(p80 * 0.72 + median * 0.28)
  const riskLevel: RiskLevel = riskScore >= 64 ? 'high' : riskScore >= 34 ? 'medium' : 'low'

  return {
    samples,
    summary: {
      riskScore,
      riskLevel,
      confidence: Math.round(quantile(confidences, 0.5)),
      suspiciousShare: Math.round((risks.filter((risk) => risk >= 34).length / risks.length) * 100),
      suggestedCorrection: Math.round(quantile(corrections, 0.6)),
      sampledFrames: samples.length,
      delegate,
    },
  }
}

export function nearestSample(samples: VideoSample[], time: number) {
  let nearest = samples[0]
  let distance = Number.POSITIVE_INFINITY
  for (const sample of samples) {
    const nextDistance = Math.abs(sample.time - time)
    if (nextDistance < distance) {
      nearest = sample
      distance = nextDistance
    }
  }
  return nearest
}

export function renderVideoCorrection(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  analysis: LegAnalysis,
  correctionPercent: number,
  roiWidthScale: number,
) {
  const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight))
  const width = Math.max(1, Math.round(video.videoWidth * scale))
  const height = Math.max(1, Math.round(video.videoHeight * scale))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const context = canvas.getContext('2d')
  if (!context) return
  context.globalAlpha = 1
  context.drawImage(video, 0, 0, width, height)

  const correction = clamp(correctionPercent / 100, 0, 0.25)
  if (correction <= 0) return
  const sourceTop = analysis.roi.top * video.videoHeight
  const sourceBottom = analysis.roi.bottom * video.videoHeight
  const destinationTop = analysis.roi.top * height
  const destinationBottom = destinationTop + (analysis.roi.bottom - analysis.roi.top) * height * (1 - correction)
  const center = ((analysis.roi.centerTop + analysis.roi.centerBottom) / 2) * width
  const maxRadius = (analysis.roi.width * roiWidthScale * width) / 2

  // Layer several clipped passes. The center receives the full inverse warp;
  // the outer passes fade into untouched pixels and reduce temporal seams.
  const passes = 7
  for (let pass = passes; pass >= 1; pass -= 1) {
    const radius = maxRadius * (0.38 + 0.62 * (pass / passes))
    context.save()
    context.beginPath()
    context.roundRect(center - radius, destinationTop - 12, radius * 2, height - destinationTop + 12, Math.max(10, radius * 0.18))
    context.clip()
    context.globalAlpha = pass === 1 ? 0.38 : 0.11
    context.drawImage(
      video,
      0,
      sourceTop,
      video.videoWidth,
      Math.max(1, sourceBottom - sourceTop),
      0,
      destinationTop,
      width,
      Math.max(1, destinationBottom - destinationTop),
    )
    context.drawImage(
      video,
      0,
      sourceBottom,
      video.videoWidth,
      Math.max(1, video.videoHeight - sourceBottom),
      0,
      destinationBottom,
      width,
      Math.max(1, height - destinationBottom),
    )
    context.restore()
  }
  context.globalAlpha = 1
}
