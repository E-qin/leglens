import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import type { LegAnalysis } from './analysis'

export type RenderOptions = {
  correction: number
  roiWidthScale: number
  showGuides: boolean
  landmarks?: NormalizedLandmark[]
}

const MAX_SIDE = 1800
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function smoothstep(value: number) {
  const x = clamp(value, 0, 1)
  return x * x * (3 - 2 * x)
}

function sampleBilinear(source: Uint8ClampedArray, width: number, height: number, x: number, y: number) {
  const x0 = clamp(Math.floor(x), 0, width - 1)
  const y0 = clamp(Math.floor(y), 0, height - 1)
  const x1 = Math.min(x0 + 1, width - 1)
  const y1 = Math.min(y0 + 1, height - 1)
  const tx = x - x0
  const ty = y - y0
  const i00 = (y0 * width + x0) * 4
  const i10 = (y0 * width + x1) * 4
  const i01 = (y1 * width + x0) * 4
  const i11 = (y1 * width + x1) * 4
  const result = [0, 0, 0, 0]
  for (let channel = 0; channel < 4; channel += 1) {
    const top = source[i00 + channel] * (1 - tx) + source[i10 + channel] * tx
    const bottom = source[i01 + channel] * (1 - tx) + source[i11 + channel] * tx
    result[channel] = top * (1 - ty) + bottom * ty
  }
  return result
}

export function outputSize(image: HTMLImageElement) {
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
  return {
    width: Math.max(1, Math.round(image.naturalWidth * scale)),
    height: Math.max(1, Math.round(image.naturalHeight * scale)),
  }
}

export function renderCorrection(
  image: HTMLImageElement,
  canvas: HTMLCanvasElement,
  analysis: LegAnalysis,
  options: RenderOptions,
) {
  const { width, height } = outputSize(image)
  canvas.width = width
  canvas.height = height
  const sourceCanvas = document.createElement('canvas')
  sourceCanvas.width = width
  sourceCanvas.height = height
  const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true })
  const outputContext = canvas.getContext('2d', { willReadFrequently: true })
  if (!sourceContext || !outputContext) throw new Error('浏览器无法创建图像画布。')

  sourceContext.drawImage(image, 0, 0, width, height)
  const sourceImage = sourceContext.getImageData(0, 0, width, height)
  const outputImage = new ImageData(new Uint8ClampedArray(sourceImage.data), width, height)

  const correction = clamp(options.correction / 100, 0, 0.28)
  const top = analysis.roi.top * height
  const bottom = analysis.roi.bottom * height
  const targetBottom = top + (bottom - top) * (1 - correction)
  const radius = (analysis.roi.width * options.roiWidthScale * width) / 2
  const yStart = Math.max(0, Math.floor(top - height * 0.05))

  for (let y = yStart; y < height; y += 1) {
    let mappedY = y
    if (correction > 0 && y >= top && y <= targetBottom) {
      mappedY = top + (y - top) / (1 - correction)
    } else if (correction > 0 && y > targetBottom) {
      const denominator = Math.max(height - targetBottom, 1)
      mappedY = bottom + ((y - targetBottom) * (height - bottom)) / denominator
    }

    const progress = clamp((y - top) / Math.max(bottom - top, 1), 0, 1)
    const center =
      (analysis.roi.centerTop * (1 - progress) + analysis.roi.centerBottom * progress) * width
    const verticalFade = y < top ? smoothstep((y - yStart) / Math.max(top - yStart, 1)) : 1
    const xMin = Math.max(0, Math.floor(center - radius))
    const xMax = Math.min(width - 1, Math.ceil(center + radius))

    for (let x = xMin; x <= xMax; x += 1) {
      const horizontal = smoothstep(1 - Math.abs(x - center) / Math.max(radius, 1))
      const weight = horizontal * verticalFade
      if (weight <= 0.001) continue
      const sampleY = y + (mappedY - y) * weight
      const rgba = sampleBilinear(sourceImage.data, width, height, x, sampleY)
      const index = (y * width + x) * 4
      outputImage.data[index] = rgba[0]
      outputImage.data[index + 1] = rgba[1]
      outputImage.data[index + 2] = rgba[2]
      outputImage.data[index + 3] = rgba[3]
    }
  }

  outputContext.putImageData(outputImage, 0, 0)
  if (options.showGuides) drawGuides(outputContext, width, height, analysis, options.landmarks)
}

export function drawGuides(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  analysis: LegAnalysis,
  landmarks?: NormalizedLandmark[],
) {
  const topX = analysis.roi.centerTop * width
  const bottomX = analysis.roi.centerBottom * width
  context.save()
  context.lineWidth = Math.max(2, width / 500)
  context.strokeStyle = 'rgba(207, 255, 99, 0.95)'
  context.setLineDash([10, 8])
  context.beginPath()
  context.moveTo(topX, analysis.roi.top * height)
  context.lineTo(bottomX, analysis.roi.bottom * height)
  context.stroke()
  context.setLineDash([])

  if (landmarks) {
    const indices = [11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]
    context.fillStyle = 'rgba(207, 255, 99, 0.95)'
    for (const index of indices) {
      const point = landmarks[index]
      context.beginPath()
      context.arc(point.x * width, point.y * height, Math.max(3, width / 260), 0, Math.PI * 2)
      context.fill()
    }
  }
  context.restore()
}
