import { test } from '@japa/runner'
import { randomBytes } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import Role from '#models/role'
import User from '#models/user'

// Cria e remove os próprios dados. Rode apenas contra um banco de teste isolado.
test.group('Admin referrals', () => {
  test('listing, filters, summary, CSV export and permission', async ({ client, assert }) => {
    const prefix = `admin-referrals-${Date.now()}`
    const email = (name: string) => `${prefix}-${name}@example.invalid`
    const code = () => randomBytes(6).toString('hex').toUpperCase()
    const roles: Role[] = []
    const users: User[] = []
    const make = async (name: string, fullName: string, googleSub?: string) => {
      const user = await User.create({
        fullName,
        email: email(name),
        password: '123456',
        emailVerified: true,
        googleSub: googleSub ?? null,
      })
      users.push(user)
      return user
    }
    const authorize = async (user: User, permissions: string[]) => {
      const role = await Role.create({
        name: `${prefix}-${permissions.length}`,
        slug: `${prefix}-${permissions.length}`,
        description: null,
        permissions,
      })
      roles.push(role)
      await user.related('roles').attach([role.id])
      const token = await User.accessTokens.create(user)
      return `Bearer ${token.value!.release()}`
    }

    try {
      const manager = await make('manager', 'Manager')
      const panelOnly = await make('panel', 'Panel Only')
      const managerAuth = await authorize(manager, [
        'acessar_painel_administrativo',
        'gerenciar_usuarios',
      ])
      const panelAuth = await authorize(panelOnly, ['acessar_painel_administrativo'])

      const ana = await make('ana', 'Ana Inviter')
      const bia = await make('bia', 'Bia Inviter')
      const carlos = await make('carlos', 'Carlos Reader')
      const google = await make('google', '=HYPERLINK("http://evil.invalid")', `${prefix}-sub`)
      const dora = await make('dora', 'Dora Reader')
      const anaCode = code()
      await db.table('invite_codes').multiInsert([
        { user_id: ana.id, code: anaCode, created_at: '2026-01-01 00:00:00' },
        { user_id: bia.id, code: code(), created_at: '2026-01-01 00:00:00' },
      ])
      await db.table('user_referrals').multiInsert([
        {
          referrer_id: ana.id,
          referred_user_id: carlos.id,
          reward_points: 10,
          rewarded_at: '2026-03-01 12:00:00',
          created_at: '2026-03-01 12:00:00',
        },
        {
          referrer_id: ana.id,
          referred_user_id: google.id,
          reward_points: 10,
          rewarded_at: '2026-03-15 12:00:00',
          created_at: '2026-03-15 12:00:00',
        },
        {
          referrer_id: bia.id,
          referred_user_id: dora.id,
          reward_points: 10,
          rewarded_at: null,
          created_at: '2026-04-01 12:00:00',
        },
        {
          referrer_id: bia.id,
          referred_user_id: null,
          reward_points: 10,
          rewarded_at: null,
          created_at: '2026-04-02 12:00:00',
        },
      ])

      const list = (query: Record<string, string | number> = {}, authorization = managerAuth) =>
        client
          .get('/admin/referrals')
          .qs({ search: prefix, ...query })
          .header('Authorization', authorization)
      const totalOf = async (query: Record<string, string | number>) => {
        const response = await list(query)
        response.assertStatus(200)
        return response.body().meta.total as number
      }

      // Permissão: o servidor não depende apenas do menu do painel.
      const anonymous = await client.get('/admin/referrals')
      anonymous.assertStatus(401)
      const denied = await list({}, panelAuth)
      denied.assertStatus(403)
      const deniedStats = await client
        .get('/admin/referrals/stats')
        .header('Authorization', panelAuth)
      deniedStats.assertStatus(403)
      const deniedExport = await client
        .get('/admin/referrals/export')
        .header('Authorization', panelAuth)
      deniedExport.assertStatus(403)

      // Listagem e formato.
      const all = await list()
      all.assertStatus(200)
      assert.equal(all.body().meta.total, 4)
      const rows = all.body().data
      assert.equal(rows[0].status, 'removed', 'mais recente primeiro')
      assert.isNull(rows[0].referred)
      assert.equal(rows[0].pointsAwarded, 0)
      const confirmed = rows.find((row: any) => row.referred?.email === email('carlos'))
      assert.equal(confirmed.status, 'confirmed')
      assert.equal(confirmed.pointsAwarded, 10)
      assert.equal(confirmed.inviteCode, anaCode)
      assert.equal(confirmed.referrer.email, email('ana'))
      assert.equal(confirmed.referred.source, 'email')
      assert.notProperty(confirmed.referred, 'googleSub')
      assert.equal(
        rows.find((row: any) => row.referred?.id === google.id).referred.source,
        'google'
      )

      // Filtros.
      assert.equal(await totalOf({ status: 'confirmed' }), 2)
      assert.equal(await totalOf({ status: 'pending' }), 1)
      assert.equal(await totalOf({ status: 'removed' }), 1)
      assert.equal(await totalOf({ status: 'bogus' }), 4)
      assert.equal(await totalOf({ source: 'google' }), 1)
      assert.equal(await totalOf({ source: 'email' }), 2)
      assert.equal(await totalOf({ referrerId: bia.id }), 2)
      assert.equal(await totalOf({ search: email('carlos') }), 1)
      assert.equal(await totalOf({ search: anaCode.toLowerCase() }), 2)
      assert.equal(await totalOf({ search: '%' }), 0, 'curingas do LIKE são escapados')
      assert.equal(await totalOf({ search: '_' }), 0)
      assert.equal(
        await totalOf({ from: '2026-03-10T00:00:00.000Z', to: '2026-03-20T00:00:00.000Z' }),
        1
      )
      assert.equal(await totalOf({ from: 'not-a-date' }), 4)
      assert.equal(await totalOf({ status: 'confirmed', source: 'google' }), 1)

      // Ordenação e paginação.
      const oldest = await list({ sort: 'createdAt', order: 'asc' })
      assert.equal(oldest.body().data[0].referred.email, email('carlos'))
      const injection = await list({ sort: 'id; drop table users' })
      injection.assertStatus(200)
      const second = await list({ limit: 3, page: 2 })
      assert.equal(second.body().data.length, 1)
      assert.equal(second.body().meta.lastPage, 2)
      const clamped = await list({ limit: 3, page: 99 })
      assert.equal(clamped.body().meta.currentPage, 2)

      // Resumo: ignora o filtro de status para mostrar a divisão completa.
      const stats = await client
        .get('/admin/referrals/stats')
        .qs({ search: prefix, status: 'pending' })
        .header('Authorization', managerAuth)
      stats.assertStatus(200)
      const summary = stats.body().data
      assert.equal(summary.total, 4)
      assert.equal(summary.confirmed, 2)
      assert.equal(summary.pending, 1)
      assert.equal(summary.removed, 1)
      assert.equal(summary.pointsAwarded, 20)
      assert.equal(summary.referrers, 2)
      assert.equal(summary.viaGoogle, 1)
      assert.equal(summary.viaEmail, 2)
      assert.equal(summary.topReferrers[0].id, ana.id)
      assert.equal(summary.topReferrers[0].invites, 2)
      assert.equal(summary.topReferrers[0].points, 20)
      assert.equal(summary.topReferrers[0].inviteCode, anaCode)

      // Exportação CSV.
      const exported = await client
        .get('/admin/referrals/export')
        .qs({ search: prefix })
        .header('Authorization', managerAuth)
      exported.assertStatus(200)
      assert.include(exported.header('content-type'), 'text/csv')
      assert.match(
        String(exported.header('content-disposition')),
        /attachment; filename="convites-\d{8}-\d{4}\.csv"/
      )
      const csv = exported.text()
      assert.isTrue(csv.startsWith('\uFEFFID;Data do convite;'))
      const lines = csv.trim().split('\r\n')
      assert.lengthOf(lines, 5)
      assert.include(csv, '"\'=HYPERLINK(""http://evil.invalid"")"', 'fórmulas são neutralizadas')
      assert.include(
        csv,
        `;${email('carlos')};E-mail e senha;Confirmado;10;01/03/2026 09:00`,
        'datas em horário de Brasília'
      )
      assert.include(csv, ';01/03/2026 09:00;')
      assert.include(csv, 'Google;Confirmado;10;')
      assert.include(csv, ';;;Conta removida;0;')
      const filtered = await client
        .get('/admin/referrals/export')
        .qs({ search: prefix, status: 'pending' })
        .header('Authorization', managerAuth)
      assert.lengthOf(filtered.text().trim().split('\r\n'), 2)
      const audit = await db
        .from('audit_logs')
        .where('user_id', manager.id)
        .where('action', 'admin.referrals_export')
      assert.lengthOf(audit, 2)
    } finally {
      await db
        .from('audit_logs')
        .whereIn(
          'user_id',
          users.map((user) => user.id)
        )
        .delete()
      await User.query()
        .whereIn(
          'id',
          users.map((user) => user.id)
        )
        .delete()
      await Role.query()
        .whereIn(
          'id',
          roles.map((role) => role.id)
        )
        .delete()
    }
  }).timeout(60000)
})
