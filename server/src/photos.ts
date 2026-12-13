import type { FastifyInstance, FastifyRequest } from 'fastify'
import sharp from 'sharp'

// Decode with a bounded pixel count, strip EXIF/GPS and re-encode. No filename or URL input.
export function registerPhotos(api: FastifyInstance, upstream: URL, authorize: (r: FastifyRequest) => Promise<boolean>) {
  let processing = 0
  api.route<{ Params: { item: string }, Body: { image?: unknown } }>({
    method: ['GET', 'PUT'], url: '/photos/:item', bodyLimit: 3 * 1024 * 1024,
    handler: async (request, reply) => {
      const item = request.params.item
      if (!await authorize(request)) return reply.code(401).send({ code:'AUTH_REQUIRED' })
      if (!/^[1-9]\d{0,18}$/.test(item) || BigInt(item) > 9223372036854775807n) return reply.code(400).send({ code:'INVALID_ITEM' })
      const write = request.method === 'PUT'
      const body: { p_item: string, p_image?: string } = { p_item:item }
      if (write) {
        const image = request.body?.image
        if (typeof image !== 'string' || !image.length || image.length > 2796204 ||
            !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) return reply.code(400).send({ code:'INVALID_IMAGE' })
        if (processing >= 2) return reply.code(429).send({ code:'BUSY' })
        processing++
        try {
          const bytes = Buffer.from(image,'base64')
          if (bytes.length > 2097152 || bytes.toString('base64') !== image) throw Error()
          if (!(bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) &&
              bytes.subarray(0,8).toString('hex') !== '89504e470d0a1a0a') throw Error()
          const output = await sharp(bytes,{limitInputPixels:16000000,failOn:'warning'})
            .rotate().flatten({ background: '#fff8ed' }).resize(960,960,{fit:'inside',withoutEnlargement:true}).jpeg({quality:82}).toBuffer()
          if (output.length > 1048576) throw Error()
          body.p_image = output.toString('base64')
        } catch {
          return reply.code(422).send({ code:'INVALID_IMAGE', message:'请选择不超过 2 MB 的 JPG 或 PNG 图片' })
        } finally { processing-- }
      }
      try {
        const rpc = write ? 'save_item_photo' : 'read_item_photo'
        const response = await fetch(new URL('/rpc/' + rpc, upstream), {
          method:'POST', headers:{authorization:request.headers.authorization || '', 'content-type':'application/json'},
          body: JSON.stringify(body), redirect:'error', signal:AbortSignal.timeout(9000),
        })
        if (response.status === 401) return reply.code(401).send({ code:'AUTH_REQUIRED' })
        if (!response.ok) throw Error()
        const result = await response.json()
        if (write && result === true) return { saved:true }
        if (!write && typeof result === 'string') return { image:result }
        return reply.code(404).send({ code:'NOT_FOUND' })
      } catch {
        return reply.code(503).send({ code:'PHOTO_UNAVAILABLE' })
      }
    },
  })
}
