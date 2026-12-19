import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import vine from '@vinejs/vine'
import { readFile } from 'node:fs/promises'

const table = 'account_deletion_requests'
const validator = vine.compile(vine.object({ email: vine.string().trim().maxLength(254).email() }))

export default class AccountDeletionRequestsController {
  private async render(response: HttpContext['response'], status = 200, notice = '') {
    const html = await readFile(app.makePath('resources/views/excluir-conta.html'), 'utf8')
    return response
      .header('Cache-Control', 'no-store')
      .header('Content-Type', 'text/html; charset=utf-8')
      .status(status)
      .send(html.replace('<!-- resultado -->', notice))
  }

  show({ response }: HttpContext) {
    return this.render(response)
  }

  async store({ request, response }: HttpContext) {
    let email: string
    try {
      const input = await request.validateUsing(validator)
      email = input.email.toLowerCase()
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'E_VALIDATION_ERROR') {
        throw error
      }
      return this.render(response, 422, '<p role="alert">Informe um endereço de e-mail válido.</p>')
    }

    try {
      await db.table(table).insert({ email })
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ER_DUP_ENTRY') {
        throw error
      }
    }
    return this.render(response, 200, '<p role="status"><strong>Solicitação recebida.</strong> O suporte entrará em contato para verificar a titularidade.</p>')
  }

  async index({ request, response }: HttpContext) {
    const page = Number(request.input('page', 1))
    const status = request.input('status', 'pending')
    if (!Number.isInteger(page) || page < 1 || page > 10000 || !['pending', 'closed'].includes(status)) {
      return response.badRequest({ message: 'Filtro ou página inválida.' })
    }

    const query = db.from(table).select('id', 'email', 'created_at', 'closed_at').orderBy('id', 'desc')
    if (status === 'closed') query.whereNotNull('closed_at')
    else query.whereNull('closed_at')
    response.header('Cache-Control', 'no-store')
    return (await query.paginate(page, 20)).toJSON()
  }

  async close({ params, response }: HttpContext) {
    const id = Number(params.id)
    if (!Number.isSafeInteger(id) || id < 1) return response.badRequest({ message: 'Solicitação inválida.' })

    const changed = await db.from(table).where('id', id).whereNull('closed_at').update({
      closed_at: new Date(),
      email: null,
    })
    if (!changed) return response.notFound({ message: 'Solicitação pendente não encontrada.' })
    return response.noContent()
  }
}
