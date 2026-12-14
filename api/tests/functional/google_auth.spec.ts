import { test } from '@japa/runner'
import { mock } from 'node:test'
import { google } from 'googleapis'
import User from '#models/user'

test('Google validates audience and requires local credentials before linking', async ({
  client,
  assert,
}) => {
  const previous = process.env.GOOGLE_WEB_CLIENT_ID
  process.env.GOOGLE_WEB_CLIENT_ID = 'test-client'
  const prefix = `google-test-${Date.now()}`
  const email = `${prefix}@example.invalid`
  const verify = mock.method(
    google.auth.OAuth2.prototype,
    'verifyIdToken',
    async ({ idToken, audience }: { idToken: string; audience: string }) => {
      if (audience !== 'test-client' || idToken === 'invalid') throw new Error('invalid token')
      return {
        getPayload: () => ({
          sub: `${prefix}-${idToken}`,
          email: idToken === 'new' ? `${prefix}-new@example.invalid` : email,
          email_verified: idToken !== 'unverified',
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
    assert.isString(created.body().data.token)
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
    ;(await login('link', 'abcdef')).assertStatus(200)
    const linked = await login('link')
    linked.assertStatus(200)
    assert.equal(linked.body().data.user.id, owner.id)
    ;(await login('different')).assertStatus(409)
  } finally {
    verify.mock.restore()
    if (previous === undefined) delete process.env.GOOGLE_WEB_CLIENT_ID
    else process.env.GOOGLE_WEB_CLIENT_ID = previous
    await User.query().where('email', 'like', `${prefix}%`).delete()
  }
})
