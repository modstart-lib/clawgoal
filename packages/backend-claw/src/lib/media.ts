import { spawn } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'
import { randomUUID } from 'crypto'
import { promises as fs } from 'fs'

export function tempPath(ext: string): string {
  return join(
    tmpdir(),
    `awx_${randomUUID().replace(/-/g, '').slice(0, 10)}.${ext}`
  )
}

export async function runFfprobe(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    const proc = spawn('ffprobe', args)
    proc.stdout.on('data', (d: Buffer) => (stdout += d.toString()))
    proc.stderr.on('data', (d: Buffer) => (stderr += d.toString()))
    proc.on('close', (code: number) => {
      if (code === 0) resolve(stdout)
      else reject(new Error(`ffprobe failed: ${stderr.slice(-300)}`))
    })
    proc.on('error', (e: Error) =>
      reject(
        new Error(`ffprobe is not installed or not available: ${e.message}`)
      )
    )
  })
}

export async function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    let stderr = ''
    const proc = spawn('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      ...args,
    ])
    proc.stderr.on('data', (d: Buffer) => (stderr += d.toString()))
    proc.on('close', (code: number) => {
      if (code === 0) resolve()
      else reject(new Error(`ffmpeg failed: ${stderr.slice(-500)}`))
    })
    proc.on('error', (e: Error) =>
      reject(
        new Error(`ffmpeg is not installed or not available: ${e.message}`)
      )
    )
  })
}

export async function ffprobeVideoInfo(
  video: string
): Promise<{ duration: number; width: number; height: number; fps: number }> {
  const info = await runFfprobe([
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height,r_frame_rate,duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    video,
  ])
  const lines = info
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
  if (lines.length < 4) throw new Error('Unable to get video info')
  const width = parseInt(lines[0], 10)
  const height = parseInt(lines[1], 10)
  const fpsParts = lines[2].split('/')
  const fps =
    fpsParts.length === 2
      ? parseFloat(fpsParts[0]) / parseFloat(fpsParts[1])
      : parseFloat(lines[2])
  const duration = parseFloat(lines[3])
  if (isNaN(width) || isNaN(height) || isNaN(fps) || isNaN(duration)) {
    throw new Error('Invalid video info data')
  }
  return { duration, width, height, fps }
}

export async function ffprobeGetMediaDuration(
  media: string,
  ms = false
): Promise<number> {
  const info = await runFfprobe([
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    media,
  ])
  const duration = parseFloat(info.trim())
  if (isNaN(duration)) throw new Error('Unable to get media duration')
  return ms ? Math.ceil(duration * 1000) : duration
}

export function normalizeTimeRanges(
  ranges: Array<{ startMs?: number; endMs?: number }>,
  durationMs: number
): Array<{ startMs: number; endMs: number }> {
  return ranges
    .map((range) => ({
      startMs: Math.max(0, Math.min(durationMs, Number(range.startMs ?? 0))),
      endMs: Math.max(0, Math.min(durationMs, Number(range.endMs ?? 0))),
    }))
    .filter((range) => range.endMs > range.startMs)
    .sort((a, b) => a.startMs - b.startMs)
    .reduce<Array<{ startMs: number; endMs: number }>>((merged, range) => {
      const last = merged[merged.length - 1]
      if (last && range.startMs <= last.endMs) {
        last.endMs = Math.max(last.endMs, range.endMs)
      } else {
        merged.push({ ...range })
      }
      return merged
    }, [])
}

export async function ffmpegCutVideoMs(
  input: string,
  startMs: number,
  endMs: number
): Promise<string> {
  const output = tempPath('mp4')
  await runFfmpeg([
    '-i',
    input,
    '-ss',
    (startMs / 1000).toFixed(3),
    '-t',
    ((endMs - startMs) / 1000).toFixed(3),
    '-c',
    'copy',
    '-avoid_negative_ts',
    'make_zero',
    '-y',
    output,
  ])
  return output
}

export async function ffmpegConcatVideos(videos: string[]): Promise<string> {
  const output = tempPath('mp4')
  if (videos.length === 1) {
    await fs.copyFile(videos[0], output)
    return output
  }
  const listFile = tempPath('txt')
  await fs.writeFile(
    listFile,
    videos.map((v) => `file '${v.replace(/'/g, "'\\''")}'`).join('\n')
  )
  try {
    await runFfmpeg([
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listFile,
      '-c',
      'copy',
      '-y',
      output,
    ])
  } finally {
    await fs.unlink(listFile).catch(() => {})
  }
  return output
}

function buildAtempoFilters(speed: number): string {
  const filters: string[] = []
  let s = Math.max(0.01, speed)
  while (s > 2.0 + 1e-6) {
    filters.push('atempo=2.0')
    s /= 2.0
  }
  while (s < 0.5 - 1e-6) {
    filters.push('atempo=0.5')
    s *= 2.0
  }
  filters.push(`atempo=${s.toFixed(6)}`)
  return filters.join(',')
}

export async function ffmpegChangeSpeed(
  input: string,
  speed: number
): Promise<string> {
  const output = tempPath('mp4')
  const vFilter = `setpts=${(1 / speed).toFixed(6)}*PTS`
  const aFilter = buildAtempoFilters(speed)
  await runFfmpeg([
    '-i',
    input,
    '-filter_complex',
    `[0:v]${vFilter}[v];[0:a]${aFilter}[a]`,
    '-map',
    '[v]',
    '-map',
    '[a]',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '18',
    '-c:a',
    'aac',
    '-y',
    output,
  ])
  return output
}

export async function cleanFiles(files: string[]): Promise<void> {
  for (const f of files) {
    await fs.unlink(f).catch(() => {})
  }
}
