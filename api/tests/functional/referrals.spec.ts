import { test } from '@japa/runner'
import { mock } from 'node:test'
import User from '#models/user'
import EmailVerification from '#models/email_verification'
import db from '@adonisjs/lucid/services/db'
import emailService from '#services/email_service'

// This suite sends no email. Run only against an isolated test database.
test.group('Invitations', () => {
  test('registration, optional code, immediate reward, duplicates and public landing', async ({
    client,
    assert,
  }) => {
    const suffix = Date.now()
    const prefix = `referral-${suffix}`
    const codes = new Map<string, string>()
    const mail = mock.method(
      emailService,
      'sendEmailVerificationCode',
      async (email: string, code: string) => {
        codes.set(email, code)
      }
    )
    const password = '123456'
    const inviter = await User.create({
      fullName: 'Inviter',
      email: `${prefix}-owner@example.invalid`,
      password,
      emailVerified: false,
    })
    const accessToken = await User.accessTokens.create(inviter)
    const token = accessToken.value!.release()
    const authorization = `Bearer ${token}`
    const email = `${prefix}-new@example.invalid`
    const noCodeEmail = `${prefix}-optional@example.invalid`
    try {
      const unauthorized = await client.get('/referrals/me')
      unauthorized.assertStatus(401)
      await client
        .post('/tamagoshi/activate')
        .header('Authorization', authorization)
        .json({ name: 'Pipo', seed: 42, catalogVersion: 2 })
      const first = await client.get('/referrals/me').header('Authorization', authorization)
      first.assertStatus(200)
      const invitation = first.body().data
      assert.match(invitation.code, /^[A-F0-9]{12}$/)
      assert.equal(invitation.totalHealthPoints, 0)
      const again = await client.get('/referrals/me').header('Authorization', authorization)
      assert.equal(again.body().data.code, invitation.code)
      const [parallelOne, parallelTwo] = await Promise.all([
        client.get('/referrals/me').header('Authorization', authorization),
        client.get('/referrals/me').header('Authorization', authorization),
      ])
      assert.equal(parallelOne.body().data.code, parallelTwo.body().data.code)
      const landing = await client.get(`/invite/${invitation.code}`)
      landing.assertStatus(200)
      assert.include(landing.text(), `readbible://auth?mode=register&amp;invite=${invitation.code}`)
      const invalid = await client
        .post('/auth/register')
        .json({ name: 'Invalid Code', email, password, inviteCode: 'FFFFFFFFFFFF' })
      invalid.assertStatus(400)
      assert.isNull(await User.findBy('email', email))
      const register = await client
        .post('/auth/register')
        .json({ name: 'New Reader', email, password, inviteCode: invitation.code.toLowerCase() })
      register.assertStatus(200)
      assert.isString(register.body().data.token)
      const registeredUser = await User.findByOrFail('email', email)
      const newbornPet = await db
        .from('tamagoshi_profiles')
        .where('user_id', registeredUser.id)
        .first()
      assert.isDefined(newbornPet)
      assert.isFalse(registeredUser.emailVerified)
      const newbornPoints = await db
        .from('tamagoshi_points')
        .where('user_id', registeredUser.id)
        .count('* as total')
        .first()
      assert.equal(Number(newbornPoints!.total), 0)

      const optional = await client
        .post('/auth/register')
        .json({ name: 'No Invitation', email: noCodeEmail, password })
      optional.assertStatus(200)
      const registeredWithoutInvite = await User.findByOrFail('email', noCodeEmail)
      const optionalPet = await db
        .from('tamagoshi_profiles')
        .where('user_id', registeredWithoutInvite.id)
        .first()
      assert.isDefined(optionalPet)

      assert.equal(codes.size, 0)
      const awarded = await client.get('/referrals/me').header('Authorization', authorization)
      assert.equal(awarded.body().data.confirmedInvites, 1)
      assert.equal(awarded.body().data.pendingInvites, 0)
      assert.equal(awarded.body().data.totalHealthPoints, 10)
      const petPoints = await client.get('/tamagoshi').header('Authorization', authorization)
      assert.equal(petPoints.body().data.score.points, 10)
      const login = await client.post('/auth/login').json({ email, password })
      login.assertStatus(200)
      const duplicate = await client
        .post('/auth/register')
        .json({ name: 'Existing Reader', email, password, inviteCode: invitation.code })
      duplicate.assertStatus(409)
      // The owner cannot attach their own code to an already existing account.
      await client
        .post('/auth/register')
        .json({ name: 'Inviter', email: inviter.email, password, inviteCode: invitation.code })
      const unchanged = await client.get('/referrals/me').header('Authorization', authorization)
      assert.equal(unchanged.body().data.totalHealthPoints, 10)
      assert.equal(unchanged.body().data.confirmedInvites, 1)
      const optionalUser = await User.findByOrFail('email', noCodeEmail)
      assert.isNull(
        await db.from('user_referrals').where('referred_user_id', optionalUser.id).first()
      )
    } finally {
      mail.mock.restore()
      const users = await User.query().where('email', 'like', `${prefix}%`)
      for (const user of users) {
        await EmailVerification.query().where('user_id', user.id).delete()
        await db.from('audit_logs').where('user_id', user.id).delete()
      }
      await User.query()
        .whereIn(
          'id',
          users.map((user) => user.id)
        )
        .delete()
    }
  }).timeout(30000)
})
