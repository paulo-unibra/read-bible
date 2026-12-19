import Note from '#models/note'
import { createNoteValidator, updateNoteValidator } from '#validators/note'
import type { HttpContext } from '@adonisjs/core/http'
import { notifyCommunityChange } from '#services/community_socket'

export default class NotesController {
  /**
   * Listar todas as anotações do usuário
   */
  async index({ auth, response }: HttpContext) {
    try {
      const user = auth.user!
      // Notas livres (sem versículo) ficam de fora: as telas de versículos, inclusive as de
      // versões antigas do app, não sabem exibi-las. Elas vêm pela Comunidade ou por /notes/:id.
      const notes = await Note.query()
        .where('user_id', user.id)
        .whereNotNull('book_id')
        .orderBy('updated_at', 'desc')

      return response.ok({
        success: true,
        data: notes,
      })
    } catch (error) {
      console.error('Error fetching notes:', error)
      return response.internalServerError({
        success: false,
        message: 'Erro ao buscar anotações',
      })
    }
  }

  /**
   * Listar anotações de um capítulo específico
   */
  async byChapter({ auth, params, response }: HttpContext) {
    try {
      const user = auth.user!
      const { bookId, chapterNumber } = params

      const notes = await Note.query()
        .where('user_id', user.id)
        .where('book_id', bookId)
        .where('chapter_number', chapterNumber)
        .orderBy('created_at', 'asc')

      return response.ok({
        success: true,
        data: notes,
      })
    } catch (error) {
      console.error('Error fetching chapter notes:', error)
      return response.internalServerError({
        success: false,
        message: 'Erro ao buscar anotações do capítulo',
      })
    }
  }

  /**
   * Buscar uma anotação específica
   */
  async show({ auth, params, response }: HttpContext) {
    try {
      const user = auth.user!
      const note = await Note.query().where('id', params.id).where('user_id', user.id).firstOrFail()

      return response.ok({
        success: true,
        data: note,
      })
    } catch (error) {
      return response.notFound({
        success: false,
        message: 'Anotação não encontrada',
      })
    }
  }

  /**
   * Criar nova anotação
   */
  async store({ auth, request, response }: HttpContext) {
    try {
      const user = auth.user!
      const payload = await request.validateUsing(createNoteValidator)

      // Nota de versículo: todos os campos do versículo. Nota livre: nenhum deles.
      const verseFields = [
        payload.bookId,
        payload.bookName,
        payload.chapterNumber,
        payload.verseNumbers,
        payload.verseText,
      ]
      const isFree = verseFields.every((field) => field === undefined)
      if (!isFree && verseFields.some((field) => field === undefined)) {
        return response.badRequest({
          success: false,
          message: 'Informe todos os dados do versículo ou nenhum deles.',
        })
      }
      if (!isFree && payload.verseNumbers!.length === 0) {
        return response.badRequest({ success: false, message: 'Informe ao menos um versículo.' })
      }

      if (isFree) {
        const note = await Note.create({
          userId: user.id,
          bookId: null,
          bookName: null,
          chapterNumber: null,
          verseNumbers: [],
          verseText: null,
          note: payload.note,
          font: payload.font ?? 'default',
          isPrivate: payload.isPrivate ?? false,
        })
        return response.created({
          success: true,
          message: 'Nota criada com sucesso',
          data: note,
        })
      }

      // Só atualizar a nota da mesma seleção, não uma que abranja mais versículos.
      const existingNote = await Note.query()
        .where('user_id', user.id)
        .where('book_id', payload.bookId!)
        .where('chapter_number', payload.chapterNumber!)
        .whereRaw('JSON_LENGTH(verse_numbers) = ?', [payload.verseNumbers!.length])
        .whereRaw('JSON_CONTAINS(verse_numbers, ?)', [JSON.stringify(payload.verseNumbers)])
        .first()

      if (existingNote) {
        // Atualizar anotação existente
        existingNote.note = payload.note
        if (payload.font !== undefined) existingNote.font = payload.font
        existingNote.verseText = payload.verseText!
        const visibilityChanged =
          payload.isPrivate !== undefined && payload.isPrivate !== existingNote.isPrivate
        existingNote.isPrivate = payload.isPrivate ?? existingNote.isPrivate
        await existingNote.save()
        if (visibilityChanged) notifyCommunityChange(user.id, false)

        return response.ok({
          success: true,
          message: 'Anotação atualizada com sucesso',
          data: existingNote,
        })
      }

      // Criar nova anotação
      const noteData = {
        userId: user.id,
        bookId: payload.bookId!,
        bookName: payload.bookName!,
        chapterNumber: payload.chapterNumber!,
        verseNumbers: payload.verseNumbers!,
        verseText: payload.verseText!,
        note: payload.note,
        font: payload.font ?? 'default',
        isPrivate: payload.isPrivate ?? false,
      }

      const note = await Note.create(noteData)

      return response.created({
        success: true,
        message: 'Anotação criada com sucesso',
        data: note,
      })
    } catch (error) {
      console.error('❌ [STORE] Erro ao criar nota:', error)
      console.error('❌ [STORE] Error stack:', error.stack)
      console.error('❌ [STORE] Error messages:', error.messages)
      return response.badRequest({
        success: false,
        message: 'Erro ao criar anotação',
        errors: error.messages || error.message,
      })
    }
  }

  /**
   * Atualizar anotação
   */
  async update({ auth, params, request, response }: HttpContext) {
    try {
      const user = auth.user!
      const payload = await request.validateUsing(updateNoteValidator)

      const note = await Note.query().where('id', params.id).where('user_id', user.id).firstOrFail()

      const visibilityChanged =
        payload.isPrivate !== undefined && payload.isPrivate !== note.isPrivate
      note.note = payload.note ?? note.note
      if (payload.font !== undefined) note.font = payload.font
      note.isPrivate = payload.isPrivate ?? note.isPrivate
      await note.save()
      if (visibilityChanged) notifyCommunityChange(user.id, false)

      return response.ok({
        success: true,
        message: 'Anotação atualizada com sucesso',
        data: note,
      })
    } catch (error) {
      console.error('Error updating note:', error)
      return response.badRequest({
        success: false,
        message: 'Erro ao atualizar anotação',
      })
    }
  }

  /**
   * Deletar anotação
   */
  async destroy({ auth, params, response }: HttpContext) {
    try {
      const user = auth.user!
      const note = await Note.query().where('id', params.id).where('user_id', user.id).firstOrFail()

      await note.delete()
      notifyCommunityChange(user.id, false)

      return response.ok({
        success: true,
        message: 'Anotação excluída com sucesso',
      })
    } catch (error) {
      console.error('Error deleting note:', error)
      return response.badRequest({
        success: false,
        message: 'Erro ao excluir anotação',
      })
    }
  }
}
