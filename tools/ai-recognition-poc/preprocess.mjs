// 图片压缩与预处理：复用仓库 server/node_modules/sharp，零新增依赖
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const serverRequire = createRequire(path.resolve(__dirname, '../../server/package.json'))
const sharp = serverRequire('sharp')

export function stripDataUri(input) {
  if (typeof input !== 'string') return ''
  const idx = input.indexOf('base64,')
  return (idx >= 0 ? input.slice(idx + 7) : input).trim()
}

// preset: 'vision' (通用视觉：长边 1024px, quality 80) | 'ocr' (日期特写/OCR：长边 1600px, quality 88)
export async function preprocessImage(base64Input, preset = 'vision') {
  const cleanB64 = stripDataUri(base64Input)
  if (!cleanB64) throw new Error('图片数据为空')
  const rawBuffer = Buffer.from(cleanB64, 'base64')
  if (rawBuffer.length === 0 || rawBuffer.length > 12 * 1024 * 1024) {
    throw new Error('图片大小需在 12 MB 以内')
  }

  const maxSide = preset === 'ocr' ? 1600 : 1024
  const quality = preset === 'ocr' ? 88 : 80

  const img = sharp(rawBuffer, { limitInputPixels: 40_000_000, failOn: 'none' })
  const meta = await img.metadata()

  const outBuffer = await sharp(rawBuffer, { limitInputPixels: 40_000_000, failOn: 'none' })
    .rotate() // 按 EXIF 自动摆正并剥离 EXIF/GPS
    .flatten({ background: '#ffffff' })
    .resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality, mozjpeg: true })
    .toBuffer()

  const outMeta = await sharp(outBuffer).metadata()
  return {
    dataUri: `data:image/jpeg;base64,${outBuffer.toString('base64')}`,
    mimeType: 'image/jpeg',
    stats: {
      preset,
      originalBytes: rawBuffer.length,
      compressedBytes: outBuffer.length,
      ratio: Number((outBuffer.length / rawBuffer.length).toFixed(3)),
      originalSize: `${meta.width || '?'}x${meta.height || '?'}`,
      compressedSize: `${outMeta.width || '?'}x${outMeta.height || '?'}`,
    },
  }
}
