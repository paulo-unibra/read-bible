import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import pointsService, {
  NOTE_SHARE_DAILY_LIMIT,
  POINTS,
  scorePeriod,
} from '#services/tamagoshi_points_service'
import { notifyCommunityChange } from '#services/community_socket'
import { REPORT_REASONS, reportCommunityNote } from '#services/note_moderation_service'
import vine from '@vinejs/vine'

const PAGE_SIZE = 20
const reportValidator = vine.compile(vine.object({ reason: vine.enum(REPORT_REASONS) }))
const commentValidator = vine.compile(
  vine.object({ text: vine.string().trim().minLength(1).maxLength(1000) })
)

export default class CommunityController {
  /**
   * Condições comuns de "quais notas este usuário pode ver": na Comunidade, só as públicas e
   * não ocultas pela moderação; em "minhas notas", todas as dele (inclusive privadas).
   */
  private visibleNotes(
    query: ReturnType<typeof db.from>,
    scope: 'community' | 'mine',
    userId: number
  ) {
    if (scope === 'mine') return query.where('n.user_id', userId)
    return query.where('n.is_private', false).where('n.community_hidden', false)
  }

  private filters(request: HttpContext['request']) {
    const scope: 'community' | 'mine' = request.input('scope') === 'mine' ? 'mine' : 'community'
    const kindInput = request.input('kind')
    const kind: 'all' | 'verse' | 'free' =
      kindInput === 'verse' || kindInput === 'free' ? kindInput : 'all'
    const rawBook = request.input('bookId')
    const bookId = rawBook === undefined || rawBook === '' ? null : Number(rawBook)
    return {
      scope,
      kind,
      bookId,
      valid: bookId === null || (Number.isSafeInteger(bookId) && bookId >= 1),
    }
  }

  async feed({ auth, request, response }: HttpContext) {
    const userId = auth.user!.id
    const page = Math.min(500, Math.max(1, Math.trunc(Number(request.input('page'))) || 1))
    const noteId = request.input('noteId')
    const { scope, kind, bookId, valid } = this.filters(request)
    if (!valid) return response.badRequest({ message: 'Livro inválido.' })
    const notes = db
      .from('notes as n')
      .join('users as author', 'author.id', 'n.user_id')
      .leftJoin('note_likes as mine', (join) => {
        join.on('mine.note_id', 'n.id').andOnVal('mine.user_id', userId)
      })
      .select(
        'n.id',
        'n.book_name',
        'n.chapter_number',
        'n.verse_numbers',
        'n.verse_text',
        'n.note',
        'n.font',
        'n.created_at',
        'n.is_private',
        'n.community_hidden',
        'author.full_name as author',
        'author.profile_picture as author_picture',
        'n.user_id',
        'mine.id as my_like'
      )
      .select(db.raw('(select count(*) from note_likes where note_id = n.id) as likes'))
      .select(db.raw('(select count(*) from note_comments where note_id = n.id) as comments'))
    this.visibleNotes(notes, scope, userId)
    if (noteId !== undefined) {
      if (!Number.isSafeInteger(Number(noteId)) || Number(noteId) < 1) return response.badRequest()
      notes.where('n.id', Number(noteId))
    }
    // Um livro específico só existe em notas de versículo, então ele sobrepõe o tipo.
    if (bookId !== null) notes.where('n.book_id', bookId)
    else if (kind === 'verse') notes.whereNotNull('n.book_id')
    else if (kind === 'free') notes.whereNull('n.book_id')
    if (scope === 'community' && request.input('sort') !== 'recent') notes.orderBy('likes', 'desc')
    const rows = await notes
      .orderBy('n.created_at', 'desc')
      .orderBy('n.id', 'desc')
      .offset((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE + 1)
    return response.ok({
      data: {
        hasMore: rows.length > PAGE_SIZE,
        notes: rows.slice(0, PAGE_SIZE).map((row) => ({
          id: row.id,
          author: row.author,
          authorProfilePicture: row.author_picture ?? null,
          bookName: row.book_name ?? null,
          chapterNumber: row.chapter_number ?? null,
          verseText: row.verse_text ?? null,
          verseNumbers:
            typeof row.verse_numbers === 'string'
              ? JSON.parse(row.verse_numbers)
              : (row.verse_numbers ?? []),
          text: row.note,
          font: row.font,
          createdAt: row.created_at,
          likes: Number(row.likes),
          liked: row.my_like != null,
          own: Number(row.user_id) === userId,
          comments: Number(row.comments),
          isPrivate: Boolean(row.is_private),
          hidden: Boolean(row.community_hidden),
        })),
      },
    })
  }

  /** Livros que têm notas visíveis no escopo, para o filtro "Livro". */
  async books({ auth, request, response }: HttpContext) {
    const { scope } = this.filters(request)
    const query = db
      .from('notes as n')
      .whereNotNull('n.book_id')
      .groupBy('n.book_id')
      .select('n.book_id')
      .select(db.raw('min(n.book_name) as book_name'))
      .count('* as total')
      .orderBy('n.book_id')
    this.visibleNotes(query, scope, auth.user!.id)
    const rows = await query
    return response.ok({
      data: {
        books: rows.map((row) => ({
          bookId: Number(row.book_id),
          name: row.book_name,
          count: Number(row.total),
        })),
      },
    })
  }

  /**
   * Registra que o usuário compartilhou uma nota e dá 3 pontos ao Tamagoshi dele. Vale para a
   * própria nota também. Só notas que ele pode ver: as suas ou as públicas (nunca as ocultas
   * pela moderação).
   */
  async share({ auth, params, response }: HttpContext) {
    const userId = auth.user!.id
    const noteId = Number(params.id)
    if (!Number.isSafeInteger(noteId) || noteId < 1) return response.notFound()
    const result = await db.transaction(async (trx) => {
      const note = await trx.from('notes').where({ id: noteId, community_hidden: false }).first()
      if (!note || (Number(note.user_id) !== userId && note.is_private)) return null
      await pointsService.ensureProfile(userId, trx)
      // Serializa os compartilhamentos do mesmo usuário para o limite diário valer sob concorrência.
      await trx.from('tamagoshi_profiles').where('user_id', userId).forUpdate().first()
      const key = { user_id: userId, source: 'note_share' }
      if (
        await trx
          .from('tamagoshi_points')
          .where({ ...key, event_key: String(noteId) })
          .first()
      ) {
        return { awarded: false, reason: 'already_shared' as const }
      }
      const today = await trx
        .from('tamagoshi_points')
        .where({ ...key, score_day: scorePeriod().day })
        .count('* as total')
        .first()
      if (Number(today?.total ?? 0) >= NOTE_SHARE_DAILY_LIMIT) {
        return { awarded: false, reason: 'daily_limit' as const }
      }
      const awarded = await pointsService.award(userId, 'note_share', DateTime.utc(), noteId, trx)
      return { awarded, reason: awarded ? null : ('already_shared' as const) }
    })
    if (!result) return response.notFound({ message: 'Anotação indisponível.' })
    if (result.awarded) notifyCommunityChange(userId, true)
    return response.ok({
      data: {
        awarded: result.awarded,
        points: result.awarded ? POINTS.note_share : 0,
        reason: result.reason,
      },
    })
  }

  async like(ctx: HttpContext) {
    return this.changeLike(ctx, true)
  }
  async unlike(ctx: HttpContext) {
    return this.changeLike(ctx, false)
  }

  async report({ auth, params, request, response }: HttpContext) {
    const noteId = Number(params.id)
    if (!Number.isSafeInteger(noteId) || noteId < 1) return response.notFound()
    const { reason } = await request.validateUsing(reportValidator)
    const result = await reportCommunityNote(noteId, auth.user!.id, reason)
    if (result === 'missing') return response.notFound({ message: 'Anotação indisponível.' })
    if (result === 'own')
      return response.forbidden({ message: 'Você não pode denunciar sua própria anotação.' })
    return response.ok({ data: { alreadyReported: result === 'duplicate' } })
  }

  private async changeLike({ auth, params, response }: HttpContext, like: boolean) {
    const userId = auth.user!.id
    const noteId = Number(params.id)
    if (!Number.isSafeInteger(noteId) || noteId < 1) return response.notFound()
    const result = await db.transaction(async (trx) => {
      const note = await trx
        .from('notes')
        .where('id', noteId)
        .where('is_private', false)
        .where('community_hidden', false)
        .forUpdate()
        .first()
      if (!note) return null
      const authorId = Number(note.user_id)
      const own = authorId === userId

      const existing = await trx
        .from('note_likes')
        .where({ note_id: noteId, user_id: userId })
        .first()
      let changed = false
      if (like && !existing) {
        const [id] = await trx.table('note_likes').insert({ note_id: noteId, user_id: userId })
        if (!own) {
          await pointsService.ensureProfile(authorId, trx)
          await pointsService.award(authorId, 'note_like', DateTime.utc(), id, trx)
        }
        changed = true
      } else if (!like && existing) {
        if (!own)
          await trx
            .from('tamagoshi_points')
            .where({ user_id: authorId, source: 'note_like', event_key: String(existing.id) })
            .delete()
        await trx.from('note_likes').where('id', existing.id).delete()
        changed = true
      }
      const count = await trx
        .from('note_likes')
        .where('note_id', noteId)
        .count('* as total')
        .first()
      return { authorId, scoreChanged: changed && !own, likes: Number(count?.total ?? 0) }
    })
    if (!result) return response.notFound({ message: 'Anotação indisponível.' })
    if (result.scoreChanged) notifyCommunityChange(result.authorId, true)
    return response.ok({ data: { liked: like, likes: result.likes } })
  }

  async comments({ auth, params, request, response }: HttpContext) {
    const noteId = Number(params.id)
    const before = Number(request.input('before', Number.MAX_SAFE_INTEGER))
    if (![noteId, before].every((id) => Number.isSafeInteger(id) && id > 0))
      return response.badRequest()
    const visible = await db
      .from('notes')
      .where({ id: noteId, is_private: false, community_hidden: false })
      .first()
    if (!visible) return response.notFound({ message: 'Anotação indisponível.' })
    const rows = await db
      .from('note_comments as c')
      .join('notes as n', 'n.id', 'c.note_id')
      .join('users as author', 'author.id', 'c.user_id')
      .where('c.note_id', noteId)
      .where('n.is_private', false)
      .where('n.community_hidden', false)
      .where('c.id', '<', before)
      .orderBy('c.id', 'desc')
      .limit(PAGE_SIZE + 1)
      .select('c.id', 'c.body', 'c.user_id', 'c.created_at', 'author.full_name as author')
    const page = rows.slice(0, PAGE_SIZE)
    return response.ok({
      data: {
        comments: page.map((row) => ({
          id: row.id,
          text: row.body,
          author: row.author,
          createdAt: row.created_at,
          own: Number(row.user_id) === auth.user!.id,
        })),
        nextBefore: rows.length > PAGE_SIZE ? page.at(-1)!.id : null,
      },
    })
  }

  async addComment({ auth, params, request, response }: HttpContext) {
    const user = auth.user!
    const noteId = Number(params.id)
    if (!Number.isSafeInteger(noteId) || noteId < 1) return response.notFound()
    const { text } = await request.validateUsing(commentValidator)
    const now = DateTime.utc()
    const result = await db.transaction(async (trx) => {
      const note = await trx
        .from('notes')
        .where({ id: noteId, is_private: false, community_hidden: false })
        .forUpdate()
        .first()
      if (!note) return null
      const [id] = await trx.table('note_comments').insert({
        note_id: noteId,
        user_id: user.id,
        body: text,
        created_at: now.toSQL({ includeOffset: false }),
      })
      const authorId = Number(note.user_id)
      if (authorId !== user.id) {
        await pointsService.ensureProfile(authorId, trx)
        await pointsService.award(authorId, 'note_comment', now, id, trx)
      }
      return { id, authorId }
    })
    if (!result) return response.notFound({ message: 'Anotação indisponível.' })
    if (result.authorId !== user.id) notifyCommunityChange(result.authorId, true)
    return response.created({
      data: { id: result.id, text, author: user.fullName, createdAt: now.toISO(), own: true },
    })
  }

  async deleteComment({ auth, params, response }: HttpContext) {
    const userId = auth.user!.id
    const noteId = Number(params.id)
    const commentId = Number(params.commentId)
    if (![noteId, commentId].every((id) => Number.isSafeInteger(id) && id > 0))
      return response.notFound()
    const authorId = await db.transaction(async (trx) => {
      const note = await trx.from('notes').where('id', noteId).forUpdate().first()
      if (!note) return null
      const deleted = await trx
        .from('note_comments')
        .where({ id: commentId, note_id: noteId, user_id: userId })
        .delete()
      if (!Number(deleted)) return null
      const ownerId = Number(note.user_id)
      if (ownerId !== userId) {
        await trx
          .from('tamagoshi_points')
          .where({ user_id: ownerId, source: 'note_comment', event_key: String(commentId) })
          .delete()
      }
      return ownerId
    })
    if (authorId === null) return response.notFound({ message: 'Comentário indisponível.' })
    if (authorId !== userId) notifyCommunityChange(authorId, true)
    return response.noContent()
  }

  async notifications({ auth, response }: HttpContext) {
    const userId = auth.user!.id
    const source = () =>
      db
        .from('note_likes as l')
        .join('notes as n', 'n.id', 'l.note_id')
        .where('n.user_id', userId)
        .where('n.is_private', false)
        .where('n.community_hidden', false)
        .whereNot('l.user_id', userId)
    const groups = source()
      .select('l.note_id')
      .select(db.raw('l.read_at is null as unread'))
      .count('* as total')
      .max('l.id as latest_id')
      .groupBy('l.note_id')
      .groupByRaw('l.read_at is null')
    const [items, badge] = await Promise.all([
      db
        .from(groups.as('activity'))
        .join('note_likes as l', 'l.id', 'activity.latest_id')
        .join('users as actor', 'actor.id', 'l.user_id')
        .join('notes as n', 'n.id', 'activity.note_id')
        .where('n.is_private', false)
        .where('n.community_hidden', false)
        .select(
          'activity.*',
          'actor.full_name as actor',
          'l.created_at',
          'n.book_name',
          'n.chapter_number'
        )
        .orderBy('activity.unread', 'desc')
        .orderBy('activity.latest_id', 'desc')
        .limit(50),
      source().whereNull('l.read_at').countDistinct('l.note_id as total').first(),
    ])
    return response.ok({
      data: {
        unread: Number(badge?.total ?? 0),
        items: items.map((row) => ({
          id: row.latest_id,
          noteId: row.note_id,
          unread: Boolean(row.unread),
          count: Number(row.total),
          actor: row.actor,
          createdAt: row.created_at,
          reference: row.book_name ? `${row.book_name} ${row.chapter_number}` : 'Nota livre',
        })),
      },
    })
  }

  async unread({ auth, response }: HttpContext) {
    const count = await db
      .from('note_likes as l')
      .join('notes as n', 'n.id', 'l.note_id')
      .where('n.user_id', auth.user!.id)
      .where('n.is_private', false)
      .where('n.community_hidden', false)
      .whereNull('l.read_at')
      .whereNot('l.user_id', auth.user!.id)
      .countDistinct('l.note_id as total')
      .first()
    return response.ok({ data: { unread: Number(count?.total ?? 0) } })
  }

  async markRead({ auth, params, request, response }: HttpContext) {
    const userId = auth.user!.id
    const noteId = Number(params.id)
    const through = Number(request.input('through'))
    if (![noteId, through].every((id) => Number.isSafeInteger(id) && id > 0))
      return response.badRequest()
    await db
      .from('note_likes')
      .where('note_id', noteId)
      .where('id', '<=', through)
      .whereNull('read_at')
      .whereIn(
        'note_id',
        db
          .from('notes')
          .where({ id: noteId, user_id: userId, is_private: false, community_hidden: false })
          .select('id')
      )
      .update({ read_at: DateTime.utc().toSQL({ includeOffset: false }) })
    notifyCommunityChange(userId, false)
    return response.ok({ data: null })
  }
}
