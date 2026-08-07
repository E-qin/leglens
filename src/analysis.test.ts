import type { Landmark, NormalizedLandmark } from '@mediapipe/tasks-vision'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { analyzeLegGeometry } from './analysis.ts'

function point(x = 0.5, y = 0.5, z = 0): NormalizedLandmark {
  return { x, y, z, visibility: 1 }
}

function fixture(stretched: boolean | 'moderate') {
  const image = Array.from({ length: 33 }, () => point())
  const world = Array.from({ length: 33 }, () => point()) as Landmark[]

  const setPair = (points: NormalizedLandmark[], left: number, right: number, y: number, halfWidth: number) => {
    points[left] = point(0.5 - halfWidth, y)
    points[right] = point(0.5 + halfWidth, y)
  }

  setPair(image, 11, 12, 0.25, 0.12)
  setPair(image, 23, 24, 0.5, 0.1)
  const kneeY = stretched === true ? 0.76 : stretched === 'moderate' ? 0.7125 : 0.7
  const ankleY = stretched === true ? 0.98 : stretched === 'moderate' ? 0.925 : 0.9
  setPair(image, 25, 26, kneeY, 0.085)
  setPair(image, 27, 28, ankleY, 0.075)
  setPair(image, 29, 30, ankleY + 0.01, 0.075)
  setPair(image, 31, 32, ankleY + 0.02, 0.09)

  setPair(world, 11, 12, 0.25, 0.12)
  setPair(world, 23, 24, 0.5, 0.1)
  setPair(world, 25, 26, 0.7, 0.085)
  setPair(world, 27, 28, 0.9, 0.075)
  setPair(world, 29, 30, 0.91, 0.075)
  setPair(world, 31, 32, 0.92, 0.09)

  return { image, world }
}

describe('analyzeLegGeometry', () => {
  it('keeps matching 2D and 3D proportions at low risk', () => {
    const { image, world } = fixture(false)
    const result = analyzeLegGeometry(image, world, 1000, 1000)

    assert.equal(result.riskLevel, 'low')
    assert.equal(result.riskScore, 0)
    assert.ok(Math.abs(result.stretchFactor - 1) < 0.01)
    assert.equal(result.suggestedCorrection, 0)
  })

  it('raises risk and proposes inverse correction for vertical leg stretching', () => {
    const { image, world } = fixture(true)
    const result = analyzeLegGeometry(image, world, 1000, 1000)

    assert.ok(result.riskScore >= 34)
    assert.ok(result.stretchFactor > 1.1)
    assert.ok(result.suggestedCorrection > 0)
    assert.ok(result.roi.top < result.roi.bottom)
  })

  it('flags a six-percent 2D/world residual as synthetic-calibration risk', () => {
    const { image, world } = fixture('moderate')
    const result = analyzeLegGeometry(image, world, 1000, 1000)

    assert.ok(result.stretchFactor > 1.05 && result.stretchFactor < 1.08)
    assert.ok(result.riskScore >= 34)
    assert.notEqual(result.riskLevel, 'low')
  })
})
