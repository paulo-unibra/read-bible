import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import app from '@adonisjs/core/services/app'
import { existsSync } from 'node:fs'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import User from '#models/user'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5i0AAAAASUVORK5CYII=',
  'base64'
)
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 7)])

test('profile pictures live in the database and are replaced, validated and removed with the user', async ({
  client,
  assert,
}) => {
  const user = await User.create({
    fullName: 'Foto no banco',
    email: `picture-${Date.now()}@example.invalid`,
    password: 'test-password',
  })
  const legacyName = `legacy${Date.now()}.png`
  const legacyFile = app.publicPath(`uploads/profile-pictures/${legacyName}`)
  try {
    const token = (await User.accessTokens.create(user)).value!.release()
    const auth = `Bearer ${token}`
    const upload = (contents: Buffer, filename: string) =>
      client
        .post('/auth/profile/picture')
        .header('Authorization', auth)
        .file('image', contents, { filename })
    const stored = () => db.from('user_profile_pictures').where('user_id', user.id)

    const first = await upload(png, 'foto.png')
    first.assertStatus(200)
    const firstPath = first.body().data.profilePicture as string
    assert.match(firstPath, /^\/uploads\/profile-pictures\/[a-z0-9]+\.png$/)
    assert.equal((await User.findOrFail(user.id)).profilePicture, firstPath)
    assert.isFalse(existsSync(app.publicPath(firstPath.slice(1))), 'nada é gravado em arquivo')
    assert.isTrue(Buffer.from((await stored().first()).data).equals(png))
    const served = await client.get(firstPath)
    served.assertStatus(200)
    served.assertHeader('content-type', 'image/png')
    served.assertHeader('x-content-type-options', 'nosniff')

    // O conteúdo decide o tipo: texto com nome ".jpg" é recusado e a foto atual é mantida.
    const fake = await upload(Buffer.from('isto não é uma imagem, apenas texto'), 'foto.jpg')
    fake.assertStatus(400)
    assert.equal((await User.findOrFail(user.id)).profilePicture, firstPath)

    // A extensão do nome não importa: um JPEG enviado como ".png" é servido como JPEG.
    const second = await upload(jpeg, 'qualquer.png')
    second.assertStatus(200)
    const secondPath = second.body().data.profilePicture as string
    assert.notEqual(secondPath, firstPath)
    assert.match(secondPath, /\.jpg$/)
    assert.lengthOf(await stored(), 1)
    ;(await client.get(firstPath)).assertStatus(404)
    ;(await client.get(secondPath)).assertHeader('content-type', 'image/jpeg')
    ;(await client.delete('/auth/profile/picture').header('Authorization', auth)).assertStatus(200)
    assert.isNull((await User.findOrFail(user.id)).profilePicture)
    assert.lengthOf(await stored(), 0)
    ;(await client.get(secondPath)).assertStatus(404)

    // Fotos antigas, gravadas em arquivo antes desta mudança, continuam sendo servidas.
    await mkdir(app.publicPath('uploads/profile-pictures'), { recursive: true })
    await writeFile(legacyFile, png)
    const legacy = await client.get(`/uploads/profile-pictures/${legacyName}`)
    legacy.assertStatus(200)
    legacy.assertHeader('content-type', 'image/png')

    // Ao trocar uma foto antiga, o arquivo dela é descartado.
    await db
      .from('users')
      .where('id', user.id)
      .update({ profile_picture: `/uploads/profile-pictures/${legacyName}` })
    ;(await upload(png, 'nova.png')).assertStatus(200)
    assert.isFalse(existsSync(legacyFile))

    // Excluir o usuário leva a foto junto.
    await user.delete()
    assert.lengthOf(await stored(), 0)
  } finally {
    await unlink(legacyFile).catch(() => {})
    await User.query().where('id', user.id).delete()
  }
})
