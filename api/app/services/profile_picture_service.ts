import { cuid } from '@adonisjs/core/helpers'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import { unlink } from 'node:fs/promises'
import path from 'node:path'

const PUBLIC_PREFIX = '/uploads/profile-pictures/'
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export const PROFILE_PICTURE_MAX_BYTES = 5 * 1024 * 1024

/**
 * Identifica a imagem pelo conteúdo, não pelo nome ou pelo tipo informado pelo cliente.
 * Como os bytes são servidos de volta a qualquer visitante, só JPEG, PNG e WebP passam.
 */
export function detectImage(buffer: Buffer): { contentType: string; extension: string } | null {
  if (buffer.length < 12 || buffer.length > PROFILE_PICTURE_MAX_BYTES) return null
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: 'jpg' }
  }
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { contentType: 'image/png', extension: 'png' }
  }
  if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') {
    return { contentType: 'image/webp', extension: 'webp' }
  }
  return null
}

// Fotos enviadas antes da mudança ainda existem em public/uploads; apagá-las é opcional.
async function removeLegacyFile(picturePath: string | null) {
  if (!picturePath) return
  const file = app.publicPath(`uploads/profile-pictures/${path.basename(picturePath)}`)
  await unlink(file).catch(() => {})
}

/**
 * Grava a foto do usuário no banco, substituindo a anterior, e devolve o caminho público
 * (o mesmo formato `/uploads/profile-pictures/<nome>` usado pelo app). Devolve null se o
 * conteúdo não for uma imagem aceita ou, com `onlyIfEmpty`, se o usuário já tiver foto.
 */
export async function saveProfilePicture(
  userId: number,
  buffer: Buffer,
  options: { onlyIfEmpty?: boolean } = {}
): Promise<string | null> {
  const image = detectImage(buffer)
  if (!image) return null

  const saved = await db.transaction(async (trx) => {
    const user = await trx.from('users').where('id', userId).forUpdate().first()
    if (!user || (options.onlyIfEmpty && user.profile_picture)) return null

    const fileName = `${cuid()}.${image.extension}`
    const picturePath = `${PUBLIC_PREFIX}${fileName}`
    await trx.from('user_profile_pictures').where('user_id', userId).delete()
    await trx.table('user_profile_pictures').insert({
      user_id: userId,
      file_name: fileName,
      content_type: image.contentType,
      data: buffer,
    })
    await trx.from('users').where('id', userId).update({ profile_picture: picturePath })
    return { picturePath, previous: (user.profile_picture as string | null) ?? null }
  })
  if (!saved) return null

  await removeLegacyFile(saved.previous)
  return saved.picturePath
}

export async function removeProfilePicture(userId: number) {
  const previous = await db.transaction(async (trx) => {
    const user = await trx.from('users').where('id', userId).forUpdate().first()
    if (!user) return null
    await trx.from('user_profile_pictures').where('user_id', userId).delete()
    await trx.from('users').where('id', userId).update({ profile_picture: null })
    return (user.profile_picture as string | null) ?? null
  })
  await removeLegacyFile(previous)
}

export async function findStoredProfilePicture(fileName: string) {
  const row = await db
    .from('user_profile_pictures')
    .where('file_name', fileName)
    .select('content_type', 'data')
    .first()
  return row ? { contentType: row.content_type as string, data: Buffer.from(row.data) } : null
}
