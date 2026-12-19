import { test } from '@japa/runner'
import { mock } from 'node:test'
import { google } from 'googleapis'
import User from '#models/user'
import db from '@adonisjs/lucid/services/db'
import { existsSync } from 'node:fs'
import app from '@adonisjs/core/services/app'

test('Google validates audience and requires local credentials before linking', async ({
  client,
  assert,
}) => {
  const previous = process.env.GOOGLE_WEB_CLIENT_ID
  process.env.GOOGLE_WEB_CLIENT_ID = 'test-client'
  const prefix = `google-test-${Date.now()}`
  const email = `${prefix}@example.invalid`
  const newEmail = `${prefix}-new@example.invalid`
  // O token traz a miniatura (=s96-c); o servidor deve baixar a versão de 400 px.
  const pictureUrl = 'https://lh3.googleusercontent.com/test-avatar=s96-c'
  const largePictureUrl = 'https://lh3.googleusercontent.com/test-avatar=s400-c'
  let linkedPicture: string | undefined
  const avatar = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5i0AAAAASUVORK5CYII=',
    'base64'
  )
  const download = mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.href !== largePictureUrl) return new Response(null, { status: 404 })
    return new Response(new Uint8Array(avatar), { headers: { 'content-type': 'image/png' } })
  })
  const verify = mock.method(
    google.auth.OAuth2.prototype,
    'verifyIdToken',
    async ({ idToken, audience }: { idToken: string; audience: string }) => {
      if (audience !== 'test-client' || idToken === 'invalid') throw new Error('invalid token')
      return {
        getPayload: () => ({
          sub: `${prefix}-${idToken}`,
          email: idToken === 'new' ? newEmail : email,
          email_verified: idToken !== 'unverified',
          picture: idToken === 'link' ? linkedPicture : pictureUrl,
        }),
      }
    }
  )
  const login = (idToken: string, password?: string) =>
    client.post('/auth/google').json({ idToken, password })
  try {
    ;(await login('invalid')).assertStatus(401)
    ;(await login('unverified')).assertStatus(401)
    const created = await login('new')
    created.assertStatus(200)
    const imported = created.body().data.user.profilePicture
    assert.isString(created.body().data.token)
    assert.match(imported, /^\/uploads\/profile-pictures\/[a-z0-9_-]+\.png$/i)
    assert.equal((await User.findByOrFail('email', newEmail)).profilePicture, imported)
    const image = await client.get(imported)
    image.assertStatus(200)
    image.assertHeader('content-type', 'image/png')
    // A foto vive no banco, não em arquivo.
    const stored = await db
      .from('user_profile_pictures')
      .where('file_name', imported.split('/').pop())
      .first()
    assert.equal(Buffer.from(stored.data).length, avatar.length)
    assert.isFalse(existsSync(app.publicPath(imported.slice(1))))

    const customPicture = '/uploads/profile-pictures/custom.png'
    const newUser = await User.findByOrFail('email', newEmail)
    newUser.profilePicture = customPicture
    await newUser.save()
    const returning = await login('new')
    returning.assertStatus(200)
    assert.equal(returning.body().data.user.profilePicture, customPicture)
    assert.equal(download.mock.callCount(), 1)
    assert.equal(String(download.mock.calls[0].arguments[0]), largePictureUrl)

    const owner = await User.create({
      email,
      fullName: 'Local user',
      password: 'abcdef',
      emailVerified: false,
    })
    const pending = await login('link')
    pending.assertStatus(401)
    assert.isTrue(pending.body().requiresPassword)
    ;(await login('link', 'wrong')).assertStatus(401)
    const linkedWithoutPicture = await login('link', 'abcdef')
    linkedWithoutPicture.assertStatus(200)
    assert.isNull(linkedWithoutPicture.body().data.user.profilePicture)
    linkedPicture = pictureUrl
    const linked = await login('link')
    linked.assertStatus(200)
    assert.equal(linked.body().data.user.id, owner.id)
    const backfilled = linked.body().data.user.profilePicture
    assert.match(backfilled, /^\/uploads\/profile-pictures\/[a-z0-9_-]+\.png$/i)
    assert.equal((await User.findOrFail(owner.id)).profilePicture, backfilled)
    ;(await login('different')).assertStatus(409)
  } finally {
    verify.mock.restore()
    download.mock.restore()
    if (previous === undefined) delete process.env.GOOGLE_WEB_CLIENT_ID
    else process.env.GOOGLE_WEB_CLIENT_ID = previous
    await User.query().where('email', 'like', `${prefix}%`).delete()
  }
})
