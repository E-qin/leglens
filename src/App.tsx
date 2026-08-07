import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { analyzeLegGeometry, type LegAnalysis, type RiskLevel } from './analysis'
import { detectPose } from './pose'
import { drawGuides, outputSize, renderCorrection } from './warp'
import VideoLab from './VideoLab'
import './styles.css'

type AppState = 'idle' | 'loading-model' | 'analyzing' | 'ready' | 'error'
type ViewMode = 'original' | 'compare' | 'corrected'

const RISK_COPY: Record<RiskLevel, { label: string; tone: string }> = {
  low: { label: '低拉伸风险', tone: 'low' },
  medium: { label: '中等拉伸风险', tone: 'medium' },
  high: { label: '较高拉伸风险', tone: 'high' },
}

function formatName(name: string) {
  return name.length > 24 ? `${name.slice(0, 21)}…` : name
}

export default function App() {
  const inputRef = useRef<HTMLInputElement>(null)
  const displayCanvasRef = useRef<HTMLCanvasElement>(null)
  const correctedCanvasRef = useRef<HTMLCanvasElement>(document.createElement('canvas'))
  const objectUrlRef = useRef<string | null>(null)
  const [state, setState] = useState<AppState>('idle')
  const [error, setError] = useState('')
  const [fileName, setFileName] = useState('')
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [landmarks, setLandmarks] = useState<NormalizedLandmark[]>([])
  const [analysis, setAnalysis] = useState<LegAnalysis | null>(null)
  const [correction, setCorrection] = useState(0)
  const [roiWidth, setRoiWidth] = useState(1)
  const [viewMode, setViewMode] = useState<ViewMode>('compare')
  const [comparePosition, setComparePosition] = useState(50)
  const [showGuides, setShowGuides] = useState(true)
  const [modelDelegate, setModelDelegate] = useState<'GPU' | 'CPU' | null>(null)

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    }
  }, [])

  const composeDisplay = useCallback(() => {
    if (!image || !displayCanvasRef.current) return
    const display = displayCanvasRef.current
    const corrected = correctedCanvasRef.current
    const { width, height } = outputSize(image)
    display.width = width
    display.height = height
    const context = display.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, width, height)

    if (viewMode === 'corrected' && corrected.width) {
      context.drawImage(corrected, 0, 0)
      if (showGuides && analysis) drawGuides(context, width, height, analysis, landmarks)
    } else {
      context.drawImage(image, 0, 0, width, height)
      if (viewMode === 'compare' && corrected.width) {
        const split = (comparePosition / 100) * width
        context.save()
        context.beginPath()
        context.rect(split, 0, width - split, height)
        context.clip()
        context.drawImage(corrected, 0, 0)
        context.restore()
        context.strokeStyle = 'rgba(255,255,255,.96)'
        context.lineWidth = Math.max(2, width / 500)
        context.beginPath()
        context.moveTo(split, 0)
        context.lineTo(split, height)
        context.stroke()
        context.fillStyle = '#10130f'
        context.font = `${Math.max(12, width / 55)}px system-ui`
        context.fillText('原图', Math.max(10, split - 58), 28)
        context.fillText('校准', Math.min(width - 58, split + 12), 28)
      }
      if (showGuides && analysis) drawGuides(context, width, height, analysis, landmarks)
    }
  }, [analysis, comparePosition, image, landmarks, showGuides, viewMode])

  useEffect(() => {
    if (!image || !analysis) {
      composeDisplay()
      return
    }
    renderCorrection(image, correctedCanvasRef.current, analysis, {
      correction,
      roiWidthScale: roiWidth,
      showGuides: false,
      landmarks,
    })
    composeDisplay()
  }, [analysis, composeDisplay, correction, image, landmarks, roiWidth, showGuides, viewMode])

  const handleFile = async (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('请选择 JPG、PNG 或 WebP 图片。')
      setState('error')
      return
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('图片请控制在 20MB 以内。')
      setState('error')
      return
    }

    setError('')
    setFileName(formatName(file.name))
    setAnalysis(null)
    setLandmarks([])
    setCorrection(0)
    setState('loading-model')
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    const objectUrl = URL.createObjectURL(file)
    objectUrlRef.current = objectUrl
    const nextImage = new Image()
    nextImage.src = objectUrl

    try {
      await nextImage.decode()
      setImage(nextImage)
      setState('analyzing')
      const pose = await detectPose(nextImage)
      const nextAnalysis = analyzeLegGeometry(
        pose.landmarks,
        pose.worldLandmarks,
        nextImage.naturalWidth,
        nextImage.naturalHeight,
      )
      setLandmarks(pose.landmarks)
      setAnalysis(nextAnalysis)
      setCorrection(nextAnalysis.suggestedCorrection)
      setModelDelegate(pose.delegate)
      setState('ready')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '分析失败，请换一张全身照重试。')
      setState('error')
    }
  }

  const reset = () => {
    setImage(null)
    setAnalysis(null)
    setLandmarks([])
    setFileName('')
    setError('')
    setState('idle')
    if (inputRef.current) inputRef.current.value = ''
  }

  const download = () => {
    correctedCanvasRef.current.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `leglens-${Date.now()}.png`
      anchor.click()
      URL.revokeObjectURL(url)
    }, 'image/png')
  }

  const risk = analysis ? RISK_COPY[analysis.riskLevel] : null
  const statusText = useMemo(() => {
    if (state === 'loading-model') return '首次加载本地姿态模型…'
    if (state === 'analyzing') return '正在计算人体关键点与比例偏移…'
    return ''
  }, [state])

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="./" aria-label="原腿镜首页">
          <span className="brand-mark">L</span>
          <span><strong>原腿镜</strong><small>LEG LENS</small></span>
        </a>
        <div className="privacy-pill"><span />本地推理 · 原图不上传</div>
        <a className="user-chip" href="https://github.com/E-qin/leglens" target="_blank" rel="noreferrer">OPEN SOURCE</a>
      </header>

      <section className="hero">
        <p className="eyebrow">GEOMETRY, NOT JUDGEMENT</p>
        <h1>看见被拉长的比例，<br /><em>试着还原它。</em></h1>
        <p className="hero-copy">用人体关键点和三维姿态先验做拉伸风险初筛，再用可控的局部逆向形变校准。结论可解释，强度由你决定。</p>
      </section>

      {!image ? (
        <section
          className="upload-card"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            void handleFile(event.dataTransfer.files[0])
          }}
        >
          <div className="upload-orbit"><span>＋</span></div>
          <h2>放入一张全身照</h2>
          <p>人物的肩、髋、膝和脚踝越清晰，结果越稳定</p>
          <button className="primary-button" onClick={() => inputRef.current?.click()}>选择图片</button>
          <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => void handleFile(event.target.files?.[0])} />
          <div className="upload-footnote"><span>JPG / PNG / WebP</span><span>最大 20MB</span><span>仅浏览器内处理</span></div>
          {state === 'error' && <p className="error-banner">{error}</p>}
        </section>
      ) : (
        <section className="workspace">
          <div className="media-panel">
            <div className="panel-head">
              <div><span className="panel-kicker">INPUT 01</span><strong>{fileName}</strong></div>
              <button className="text-button" onClick={reset}>换一张</button>
            </div>
            <div className="canvas-stage">
              <canvas ref={displayCanvasRef} />
              {(state === 'loading-model' || state === 'analyzing') && (
                <div className="processing"><span className="spinner" /><strong>{statusText}</strong><small>媒体没有离开你的浏览器</small></div>
              )}
              {state === 'error' && <div className="processing error"><strong>没有完成分析</strong><small>{error}</small></div>}
            </div>
            {analysis && (
              <div className="view-controls">
                <div className="segmented">
                  {(['original', 'compare', 'corrected'] as ViewMode[]).map((mode) => (
                    <button key={mode} className={viewMode === mode ? 'active' : ''} onClick={() => setViewMode(mode)}>
                      {{ original: '原图', compare: '对比', corrected: '校准' }[mode]}
                    </button>
                  ))}
                </div>
                {viewMode === 'compare' && <input aria-label="前后对比位置" type="range" min="15" max="85" value={comparePosition} onChange={(event) => setComparePosition(Number(event.target.value))} />}
                <label className="check"><input type="checkbox" checked={showGuides} onChange={(event) => setShowGuides(event.target.checked)} /><span />关键点</label>
              </div>
            )}
          </div>

          <aside className="analysis-panel">
            {!analysis ? (
              <div className="analysis-placeholder"><span className="pulse-dot" /><h2>正在建立几何基线</h2><p>同时比较二维观测比例与三维人体先验，减少“天生长腿”被误判的概率。</p></div>
            ) : (
              <>
                <div className="result-head"><div><span className="panel-kicker">RISK ESTIMATE</span><h2>拉伸风险初筛</h2></div><span className={`risk-badge ${risk?.tone}`}>{risk?.label}</span></div>
                <div className="score-block"><strong>{analysis.riskScore}</strong><span>/ 100</span><div className="score-track"><i style={{ width: `${analysis.riskScore}%` }} /></div></div>
                <p className="result-summary">模型观察到二维比例相对人体三维先验偏移 <b>{(analysis.stretchFactor * 100 - 100).toFixed(1)}%</b>。这只是风险信号，不等同于认定图片被修改。</p>

                <div className="evidence-list">
                  {analysis.evidence.map((item, index) => <div key={item}><span>{String(index + 1).padStart(2, '0')}</span><p>{item}</p></div>)}
                </div>

                <div className="control-card">
                  <div className="control-title"><span>校准强度</span><strong>{correction}%</strong></div>
                  <input type="range" min="0" max="25" value={correction} onChange={(event) => setCorrection(Number(event.target.value))} />
                  <div className="range-labels"><span>不处理</span><button onClick={() => setCorrection(analysis.suggestedCorrection)}>采用建议 {analysis.suggestedCorrection}%</button><span>强校准</span></div>
                  <div className="control-title second"><span>作用范围</span><strong>{Math.round(roiWidth * 100)}%</strong></div>
                  <input type="range" min="70" max="140" value={Math.round(roiWidth * 100)} onChange={(event) => setRoiWidth(Number(event.target.value) / 100)} />
                </div>

                <button className="download-button" onClick={download}><span>↓</span>下载校准图</button>
                <div className="tech-line"><span>{modelDelegate} 推理</span><span>关键点置信度 {analysis.confidence}%</span><span>最长边 1800px 输出</span></div>
              </>
            )}
          </aside>
        </section>
      )}

      <VideoLab />

      <section className="method">
        <div><span className="panel-kicker">HOW IT WORKS</span><h2>我们测量的是形变，<br />不是人的好坏。</h2></div>
        <ol>
          <li><span>01</span><div><strong>姿态定位</strong><p>在设备端识别 33 个人体关键点，不上传原图。</p></div></li>
          <li><span>02</span><div><strong>双空间对照</strong><p>比较二维画面比例与三维人体先验，输出风险与证据。</p></div></li>
          <li><span>03</span><div><strong>可逆校准</strong><p>沿腿部中心线做平滑局部压缩，保留原图与强度控制。</p></div></li>
        </ol>
      </section>

      <footer><p>实验性工具 · 不用于鉴定他人诚信、身体评价或平台执法</p><p>LegLens Open Source · 图片 MVP + 视频 Beta</p></footer>
    </main>
  )
}
