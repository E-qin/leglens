import { useEffect, useRef, useState } from 'react'
import {
  analyzeVideo,
  nearestSample,
  renderVideoCorrection,
  type VideoAnalysisResult,
} from './video'

const LEVEL_COPY = {
  low: '低拉伸风险',
  medium: '中等拉伸风险',
  high: '较高拉伸风险',
}

type CapturableVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream
  mozCaptureStream?: () => MediaStream
}

function waitForSeek(video: HTMLVideoElement, time: number) {
  return new Promise<void>((resolve) => {
    if (Math.abs(video.currentTime - time) < 0.01) {
      resolve()
      return
    }
    video.addEventListener('seeked', () => resolve(), { once: true })
    video.currentTime = time
  })
}

export default function VideoLab() {
  const inputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const exportUrlRef = useRef<string | null>(null)
  const [source, setSource] = useState('')
  const [fileName, setFileName] = useState('')
  const [result, setResult] = useState<VideoAnalysisResult | null>(null)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [status, setStatus] = useState<'idle' | 'loading' | 'analyzing' | 'ready' | 'error'>('idle')
  const [error, setError] = useState('')
  const [correction, setCorrection] = useState(0)
  const [roiWidth, setRoiWidth] = useState(1)
  const [showPreview, setShowPreview] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [exportArtifact, setExportArtifact] = useState<{ url: string; name: string; size: number } | null>(null)

  useEffect(() => {
    return () => {
      if (source) URL.revokeObjectURL(source)
    }
  }, [source])

  useEffect(() => () => {
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current)
  }, [])

  useEffect(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || !result?.samples.length) return
    let cancelled = false
    let frameCallback = 0
    let animationFrame = 0

    const paint = () => {
      if (cancelled || video.readyState < 2) return
      const sample = nearestSample(result.samples, video.currentTime)
      renderVideoCorrection(video, canvas, sample.analysis, correction, roiWidth)
    }
    const schedule = () => {
      if (cancelled) return
      if ('requestVideoFrameCallback' in video) {
        frameCallback = video.requestVideoFrameCallback(() => {
          paint()
          schedule()
        })
      } else {
        animationFrame = requestAnimationFrame(() => {
          paint()
          schedule()
        })
      }
    }

    paint()
    schedule()
    video.addEventListener('seeked', paint)
    video.addEventListener('timeupdate', paint)
    return () => {
      cancelled = true
      if (frameCallback && 'cancelVideoFrameCallback' in video) video.cancelVideoFrameCallback(frameCallback)
      if (animationFrame) cancelAnimationFrame(animationFrame)
      video.removeEventListener('seeked', paint)
      video.removeEventListener('timeupdate', paint)
    }
  }, [correction, result, roiWidth])

  const selectFile = (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('video/')) {
      setStatus('error')
      setError('请选择 MP4、WebM 或浏览器可解码的视频。')
      return
    }
    if (file.size > 90 * 1024 * 1024) {
      setStatus('error')
      setError('视频请控制在 90MB 以内。')
      return
    }
    setResult(null)
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current)
    exportUrlRef.current = null
    setExportArtifact(null)
    setError('')
    setProgress({ done: 0, total: 0 })
    setFileName(file.name.length > 30 ? `${file.name.slice(0, 27)}…` : file.name)
    setSource(URL.createObjectURL(file))
    setStatus('loading')
  }

  const onMetadata = async () => {
    const video = videoRef.current
    if (!video) return
    if (video.duration > 30) {
      setStatus('error')
      setError('视频 Beta 当前支持最长 30 秒；请先截取代表性片段。')
      return
    }
    try {
      setStatus('analyzing')
      const nextResult = await analyzeVideo(video, (done, total) => setProgress({ done, total }))
      setResult(nextResult)
      setCorrection(nextResult.summary.suggestedCorrection)
      setStatus('ready')
    } catch (reason) {
      setStatus('error')
      setError(reason instanceof Error ? reason.message : '视频分析失败。')
    }
  }

  const exportCorrected = async () => {
    const video = videoRef.current as CapturableVideo | null
    const canvas = canvasRef.current
    if (!video || !canvas || !result || !window.MediaRecorder) {
      setError('当前浏览器不支持视频录制导出，请使用最新版 Chrome。')
      return
    }
    try {
      setExporting(true)
      setError('')
      setShowPreview(true)
      await waitForSeek(video, 0)
      const stream = canvas.captureStream(30)
      const sourceStream = video.captureStream?.() ?? video.mozCaptureStream?.()
      sourceStream?.getAudioTracks().forEach((track) => stream.addTrack(track.clone()))
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm'
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5_000_000 })
      const chunks: BlobPart[] = []
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size) chunks.push(event.data)
      })
      const stopped = new Promise<void>((resolve) => recorder.addEventListener('stop', () => resolve(), { once: true }))
      const ended = new Promise<void>((resolve) => video.addEventListener('ended', () => resolve(), { once: true }))
      recorder.start(500)
      await video.play()
      await ended
      recorder.stop()
      await stopped
      const blob = new Blob(chunks, { type: mimeType })
      if (!blob.size) throw new Error('视频录制结果为空，请重试。')
      if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current)
      const url = URL.createObjectURL(blob)
      exportUrlRef.current = url
      const name = `leglens-video-${Date.now()}.webm`
      setExportArtifact({ url, name, size: blob.size })
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.click()
      stream.getTracks().forEach((track) => track.stop())
      await waitForSeek(video, 0)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '视频导出失败。')
    } finally {
      setExporting(false)
    }
  }

  const reset = () => {
    setSource('')
    setFileName('')
    setResult(null)
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current)
    exportUrlRef.current = null
    setExportArtifact(null)
    setStatus('idle')
    setError('')
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    <section className="video-lab" id="video-lab">
      <div className="video-lab-head">
        <div><span className="panel-kicker">VIDEO BETA</span><h2>跳舞视频，也可以看时间线。</h2></div>
        <p>抽帧识别持续性拉伸信号，平滑相邻帧的校准区域。最长 30 秒，分析和导出均在浏览器完成。</p>
      </div>

      {!source ? (
        <div className="video-upload">
          <div><strong>上传代表性视频片段</strong><span>MP4 / WebM · ≤ 30 秒 · ≤ 90MB</span></div>
          <button className="outline-button" onClick={() => inputRef.current?.click()}>选择视频</button>
          <input ref={inputRef} hidden type="file" accept="video/mp4,video/webm,video/quicktime" onChange={(event) => selectFile(event.target.files?.[0])} />
          {status === 'error' && <p className="video-error">{error}</p>}
        </div>
      ) : (
        <div className="video-workspace">
          <div className="video-viewer">
            <div className="panel-head"><div><span className="panel-kicker">VIDEO INPUT</span><strong>{fileName}</strong></div><button className="text-button" onClick={reset}>换视频</button></div>
            <div className={`video-pair ${showPreview && result ? 'with-preview' : ''}`}>
              <figure><video ref={videoRef} src={source} controls={!exporting} playsInline onLoadedMetadata={() => void onMetadata()} /><figcaption>原视频</figcaption></figure>
              {result && <figure className={showPreview ? '' : 'hidden-preview'}><canvas ref={canvasRef} /><figcaption>时序校准预览</figcaption></figure>}
              {(status === 'loading' || status === 'analyzing') && <div className="video-processing"><span className="spinner" /><strong>{status === 'loading' ? '正在读取视频…' : `正在分析 ${progress.done} / ${progress.total || '…'} 帧`}</strong><small>首次视频模型加载可能需要十几秒</small></div>}
            </div>
          </div>

          <aside className="video-report">
            {result ? (
              <>
                <div className="result-head"><div><span className="panel-kicker">TEMPORAL RISK</span><h2>视频拉伸风险</h2></div><span className={`risk-badge ${result.summary.riskLevel}`}>{LEVEL_COPY[result.summary.riskLevel]}</span></div>
                <div className="video-score"><strong>{result.summary.riskScore}</strong><span>/100</span><p>{result.summary.sampledFrames} 个有效帧 · 可疑帧占比 {result.summary.suspiciousShare}%</p></div>
                <div className="timeline" aria-label="视频风险时间线">
                  {result.samples.map((sample) => <i key={sample.time} title={`${sample.time.toFixed(1)}s · ${sample.analysis.riskScore}`} style={{ height: `${Math.max(8, sample.analysis.riskScore)}%` }} />)}
                </div>
                <div className="timeline-scale"><span>0s</span><span>{videoRef.current?.duration.toFixed(1)}s</span></div>

                <div className="control-card video-controls">
                  <div className="control-title"><span>时序校准强度</span><strong>{correction}%</strong></div>
                  <input aria-label="视频校准强度" type="range" min="0" max="22" value={correction} onChange={(event) => setCorrection(Number(event.target.value))} />
                  <div className="control-title second"><span>作用范围</span><strong>{Math.round(roiWidth * 100)}%</strong></div>
                  <input aria-label="视频校准范围" type="range" min="75" max="135" value={Math.round(roiWidth * 100)} onChange={(event) => setRoiWidth(Number(event.target.value) / 100)} />
                  <label className="preview-toggle"><input type="checkbox" checked={showPreview} onChange={(event) => setShowPreview(event.target.checked)} />显示校准预览</label>
                </div>

                <button className="download-button" disabled={exporting} onClick={() => void exportCorrected()}>{exporting ? '实时生成中，请保持页面打开…' : '导出校准视频 · WebM'}</button>
                {exportArtifact && (
                  <div className="video-export-ready" role="status">
                    <span>已生成 {(exportArtifact.size / 1024 / 1024).toFixed(2)} MB WebM</span>
                    <a href={exportArtifact.url} download={exportArtifact.name}>再次下载</a>
                  </div>
                )}
                <p className="video-note">导出按原视频时长实时运行；浏览器支持时保留音频。舞蹈遮挡、快速转身和镜头切换会降低稳定性。</p>
                {error && <p className="video-error">{error}</p>}
              </>
            ) : (
              <div className="analysis-placeholder"><span className="pulse-dot" /><h2>逐帧建立姿态轨迹</h2><p>不是把单图分数简单平均，而是看风险是否持续、是否与动作同步，以及相邻帧的形变场是否稳定。</p>{status === 'error' && <p className="video-error">{error}</p>}</div>
            )}
          </aside>
        </div>
      )}
    </section>
  )
}
