import { useRef, useState } from 'react'
import { FFmpeg } from '@ffmpeg/ffmpeg'
import { fetchFile, toBlobURL } from '@ffmpeg/util'
import './App.css'

type ConvertedFile = { name: string; size: number; url: string }

const formatOptions: Record<string, string[]> = {
  image: ['PDF', 'PNG', 'JPG', 'WEBP'],
  audio: ['MP3', 'WAV'],
  video: ['MP3', 'MP4', 'WEBM', 'WAV'],
}

function getFileCategory(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase()
  if (file.type.startsWith('image') || ['jpg', 'jpeg', 'png'].includes(extension ?? '')) return 'image'
  if (file.type.startsWith('audio')) return 'audio'
  if (file.type.startsWith('video') || ['mp4', 'mkv', 'mpr'].includes(extension ?? '')) return 'video'
  return 'file'
}

function iconForFile(file: File) {
  return getFileCategory(file)
}

function formatBytes(bytes: number) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`
}

function App() {
  const inputRef = useRef<HTMLInputElement>(null)
  const ffmpegRef = useRef<FFmpeg | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [outputFormat, setOutputFormat] = useState('MP3')
  const [quality, setQuality] = useState(80)
  const [maxSizeMb, setMaxSizeMb] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const [isConverting, setIsConverting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [converted, setConverted] = useState<ConvertedFile | null>(null)
  const [error, setError] = useState('')
  const [sizeNotice, setSizeNotice] = useState('')

  const fileCategory = file ? getFileCategory(file) : null

  const currentFormats = fileCategory && fileCategory !== 'file'
    ? formatOptions[fileCategory]
    : ['MP3', 'WAV', 'MP4', 'WEBM', 'PNG', 'JPG', 'WEBP']

  const selectFile = (selected: File) => {
    setFile(selected)
    setConverted(null)
    setError('')
    setSizeNotice('')
    const category = getFileCategory(selected)
    const formats = category === 'file'
      ? ['MP3', 'WAV', 'MP4', 'WEBM', 'PNG', 'JPG', 'WEBP']
      : formatOptions[category]
    setOutputFormat(formats[0])
  }

  const loadFFmpeg = async () => {
    if (ffmpegRef.current?.loaded) return ffmpegRef.current
    const ffmpeg = new FFmpeg()
    ffmpeg.on('progress', ({ progress: value }) => {
      setProgress(Math.max(1, Math.min(100, Math.round(value * 100))))
    })
    const baseURL = '/ffmpeg'
    await ffmpeg.load({
      coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
    })
    ffmpegRef.current = ffmpeg
    return ffmpeg
  }

  const convertFile = async () => {
    if (!file) {
      setError('Choose a file first.')
      return
    }
    setIsConverting(true)
    setProgress(2)
    setError('')
    setSizeNotice('')
    setConverted(null)

    try {
      const maxSizeBytes = maxSizeMb ? Number(maxSizeMb) * 1024 * 1024 : null
      if (maxSizeMb && (!Number.isFinite(maxSizeBytes) || !maxSizeBytes || maxSizeBytes <= 0)) {
        throw new Error('Enter a valid maximum size in MB.')
      }

      if (outputFormat === 'PDF') {
        const { jsPDF } = await import('jspdf')
        const image = await createImageBitmap(file)
        let scale = 1
        let imageQuality = quality / 100
        let blob: Blob | null = null
        try {
          for (let attempt = 0; attempt < (maxSizeBytes ? 6 : 1); attempt++) {
            const canvas = document.createElement('canvas')
            canvas.width = Math.max(1, Math.round(image.width * scale))
            canvas.height = Math.max(1, Math.round(image.height * scale))
            const context = canvas.getContext('2d')
            if (!context) throw new Error('Could not prepare the image for PDF conversion.')
            context.fillStyle = '#fff'
            context.fillRect(0, 0, canvas.width, canvas.height)
            context.drawImage(image, 0, 0, canvas.width, canvas.height)

            const pdf = new jsPDF({
              orientation: canvas.width > canvas.height ? 'landscape' : 'portrait',
              unit: 'pt',
              format: [canvas.width, canvas.height],
              compress: true,
            })
            pdf.addImage(canvas.toDataURL('image/jpeg', imageQuality), 'JPEG', 0, 0, canvas.width, canvas.height)
            blob = pdf.output('blob')
            if (!maxSizeBytes || blob.size <= maxSizeBytes) break

            const reduction = Math.min(0.85, Math.sqrt(maxSizeBytes / blob.size))
            if (imageQuality > 0.25) imageQuality = Math.max(0.25, imageQuality * reduction)
            else scale = Math.max(0.2, scale * reduction)
          }
        } finally {
          image.close()
        }
        if (!blob) throw new Error('Could not create the PDF.')
        const baseName = file.name.replace(/\.[^/.]+$/, '')
        setConverted({ name: `${baseName}.pdf`, size: blob.size, url: URL.createObjectURL(blob) })
        if (maxSizeBytes && blob.size > maxSizeBytes) {
          setSizeNotice(`Could not reach ${maxSizeMb} MB; the PDF is ${formatBytes(blob.size)}.`)
        }
        setProgress(100)
        return
      }

      const ffmpeg = await loadFFmpeg()
      const fileExtension = file.name.split('.').pop()?.toLowerCase() || 'bin'
      const inputExtension = fileExtension === 'mpr' ? 'mp4' : fileExtension
      const inputName = `input.${inputExtension}`
      const extension = outputFormat.toLowerCase() === 'jpg' ? 'jpg' : outputFormat.toLowerCase()
      const outputName = `output.${extension}`
      await ffmpeg.writeFile(inputName, await fetchFile(file))

      const lossyFormats = ['mp3', 'jpg', 'webp', 'mp4', 'webm']
      const attempts = maxSizeBytes && lossyFormats.includes(extension) ? 5 : 1
      let data: Uint8Array | null = null
      for (let attempt = 0; attempt < attempts; attempt++) {
        if (attempt > 0) await ffmpeg.deleteFile(outputName)
        const args = ['-i', inputName]
        if (['mp3', 'wav'].includes(extension)) {
          args.push('-vn')
          if (extension === 'mp3') args.push('-codec:a', 'libmp3lame', '-q:a', String(Math.min(9, Math.round(9 - quality / 10) + attempt * 2)))
        } else if (extension === 'jpg') {
          args.push('-q:v', String(Math.min(31, Math.max(2, Math.round(31 - quality * 0.29) + attempt * 5))))
        } else if (extension === 'png') {
          args.push('-compression_level', String(Math.round((100 - quality) / 10)))
        } else if (extension === 'webp') {
          args.push('-quality', String(Math.max(5, quality - attempt * 15)))
        } else if (extension === 'mp4') {
          args.push('-c:v', 'libx264', '-crf', String(Math.min(51, Math.round(51 - quality / 2) + attempt * 10)), '-c:a', 'aac')
        } else if (extension === 'webm') {
          args.push('-c:v', 'libvpx-vp9', '-crf', String(Math.min(63, Math.round(63 - quality / 2) + attempt * 10)), '-b:v', '0', '-c:a', 'libopus')
        }
        args.push(outputName)
        await ffmpeg.exec(args)
        const output = await ffmpeg.readFile(outputName)
        if (typeof output === 'string') throw new Error('Unexpected conversion output.')
        data = output
        if (!maxSizeBytes || output.byteLength <= maxSizeBytes) break
      }
      if (!data) throw new Error('Conversion produced no output.')

      const mime = extension === 'mp3' ? 'audio/mpeg'
        : extension === 'wav' ? 'audio/wav'
          : extension === 'mp4' ? 'video/mp4'
            : extension === 'webm' ? 'video/webm'
              : extension === 'png' ? 'image/png'
                : extension === 'jpg' ? 'image/jpeg'
                  : 'image/webp'
      const bytes = new Uint8Array(data.byteLength)
      bytes.set(data)
      const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
      const baseName = file.name.replace(/\.[^/.]+$/, '')
      setConverted({ name: `${baseName}.${extension}`, size: bytes.byteLength, url })
      if (maxSizeBytes && bytes.byteLength > maxSizeBytes) {
        setSizeNotice(`Could not reach ${maxSizeMb} MB; the file is ${formatBytes(bytes.byteLength)}.`)
      }
      setProgress(100)
      await ffmpeg.deleteFile(inputName)
      await ffmpeg.deleteFile(outputName)
    } catch (conversionError) {
      setError(conversionError instanceof Error ? conversionError.message : 'Conversion failed. Please try another format.')
      setProgress(0)
    } finally {
      setIsConverting(false)
    }
  }

  const downloadConverted = () => {
    if (!converted) return
    const anchor = document.createElement('a')
    anchor.href = converted.url
    anchor.download = converted.name
    anchor.click()
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Sheldon Converter home">
          <span className="brand-mark">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l4 4v14H7V3Z" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M14 3v5h5M10 13h5M12.5 10.5v5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </span>
          <span>Sheldon</span><span className="brand-subtitle">FILE CONVERTER</span>
        </a>
        <nav className="nav-links" aria-label="Main navigation">
          <a className="active" href="#">Convert</a><a href="#formats">Formats</a><a href="#privacy">Privacy</a>
        </nav>
        <button className="theme-button" type="button" aria-label="Toggle theme">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.5" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" /></svg>
        </button>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span></span> PRIVATE &amp; OFFLINE</div>
          <h1>Convert files,<br /><em>without limits.</em></h1>
          <p>Fast, private, and completely offline. Convert images, audio, and video directly in your browser.</p>
        </div>

        <div className="converter-card">
          <div
            className={`dropzone ${isDragging ? 'dragging' : ''} ${file ? 'has-file' : ''}`}
            onDragOver={(event) => { event.preventDefault(); setIsDragging(true) }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(event) => {
              event.preventDefault()
              setIsDragging(false)
              const dropped = event.dataTransfer.files[0]
              if (dropped) selectFile(dropped)
            }}
            onClick={() => inputRef.current?.click()}
          >
            <input ref={inputRef} type="file" accept="image/*,audio/*,video/*,.mp4,.mkv,.mpr,.jpg,.jpeg,.png"
              onChange={(event) => event.target.files?.[0] && selectFile(event.target.files[0])} hidden />
            {file ? (
              <div className="selected-file">
                <div className={`file-icon ${iconForFile(file)}`}>{iconForFile(file) === 'image' ? '↗' : iconForFile(file) === 'video' ? '▶' : '♫'}</div>
                <div className="file-details"><strong>{file.name}</strong><span>{formatBytes(file.size)} · Ready to convert</span></div>
                <button type="button" className="remove-file" onClick={(event) => { event.stopPropagation(); setFile(null); setConverted(null); setError('') }} aria-label="Remove file">×</button>
              </div>
            ) : (
              <>
                <div className="upload-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7.5 8.5 12 4l4.5 4.5M4 15v4h16v-4" /></svg></div>
                <strong>Drop your file here</strong><span>or <b>browse files</b></span>
              </>
            )}
          </div>

          <div className={`conversion-controls ${outputFormat === 'PDF' ? 'pdf-controls' : ''}`}>
            <label><span>Convert to</span><div className="select-wrap">
              <select value={outputFormat} onChange={(event) => setOutputFormat(event.target.value)}>
                {currentFormats.map((format) => <option key={format}>{format}</option>)}
              </select><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg>
            </div></label>
            {outputFormat !== 'PDF' && (
              <label className="quality-control"><span>Quality <b>{quality}%</b></span>
                <input type="range" min="10" max="100" value={quality} onChange={(event) => setQuality(Number(event.target.value))} />
              </label>
            )}
            <label className="size-control"><span>Max size (MB)</span>
              <input type="number" min="0.1" step="0.1" placeholder="No limit" value={maxSizeMb} onChange={(event) => setMaxSizeMb(event.target.value)} />
            </label>
          </div>

          {error && <div className="status-message error">{error}</div>}
          {sizeNotice && <div className="status-message">{sizeNotice}</div>}
          {isConverting && <div className="progress-row"><div className="progress-track"><span style={{ width: `${progress}%` }} /></div><b>{progress}%</b></div>}
          {converted ? (
            <button className="convert-button" type="button" onClick={downloadConverted}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 21h16" /></svg>
              Download · {formatBytes(converted.size)}
            </button>
          ) : (
            <button className="convert-button" type="button" onClick={convertFile} disabled={isConverting}>
              {isConverting ? 'Converting…' : 'Convert file'}
              {!isConverting && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M14 7l5 5-5 5" /></svg>}
            </button>
          )}
        </div>
      </section>

      <section className="formats-strip" id="formats">
        <div className="format-card"><span className="format-icon purple">▧</span><div><strong>Images</strong><small>JPG, PNG, PDF</small></div></div>
        <div className="format-card"><span className="format-icon orange">♫</span><div><strong>Audio</strong><small>MP3, WAV</small></div></div>
        <div className="format-card"><span className="format-icon blue">▶</span><div><strong>Video</strong><small>MP4, WEBM</small></div></div>
        <div className="format-card private-card" id="privacy"><span className="format-icon green">✓</span><div><strong>100% Private</strong><small>Files never leave your device</small></div></div>
      </section>
    </main>
  )
}

export default App
