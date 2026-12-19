import { test } from '@japa/runner'
import Role from '#models/role'
import User from '#models/user'

test.group('Account deletion requests', () => {
  test('public intake, duplicate handling, admin authorization and closing', async ({ client, assert }) => {
    const email = 'account-deletion-test@example.com'
    const adminPath = '/admin/requests'
    const publicPath = '/excluir-conta'

    const authorize = async (slug: string, permissions: string[]) => {
      const user = await User.create({ fullName: slug, email: `${slug}@example.com`, password: '123456', emailVerified: true })
      const role = await Role.create({ name: slug, slug, permissions })
      await user.related('roles').attach([role.id])
      const token = await User.accessTokens.create(user)
      return `Bearer ${token.value!.release()}`
    }

    const page = await client.get(publicPath)
    page.assertStatus(200)
    assert.include(page.text(), 'method="post"')
    ;(await client.post(publicPath).form({ email: 'invalido' })).assertStatus(422)
    for (const address of [email, email.toUpperCase()]) {
      const sent = await client.post(publicPath).form({ email: address })
      sent.assertStatus(200)
      assert.include(sent.text(), 'Solicitação recebida')
      assert.notInclude(sent.text(), address)
    }

    const anon = await client.get(adminPath).header('Accept', 'application/json')
    anon.assertStatus(401)
    const panel = await authorize('request-test-panel', ['acessar_painel_administrativo'])
    const manager = await authorize('request-test-manager', ['acessar_painel_administrativo', 'gerenciar_usuarios'])
    ;(await client.get(adminPath).header('Authorization', panel)).assertStatus(403)
    const pending = await client.get(adminPath).header('Authorization', manager)
    pending.assertStatus(200)
    const rows = pending.body().data.filter((row: { email: string }) => row.email === email)
    assert.lengthOf(rows, 1)
    const closePath = `${adminPath}/${rows[0].id}/close`
    ;(await client.patch(closePath).header('Authorization', panel)).assertStatus(403)
    ;(await client.patch(closePath).header('Authorization', manager)).assertStatus(204)
    const closed = await client.get(adminPath).qs({ status: 'closed' }).header('Authorization', manager)
    closed.assertStatus(200)
    const row = closed.body().data.find((item: { id: number }) => item.id === rows[0].id)
    assert.isNull(row.email)
    assert.isOk(row.closed_at)
  })
})
