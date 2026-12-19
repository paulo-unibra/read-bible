import vine from '@vinejs/vine'

// Os campos do versículo são opcionais: uma nota livre não os envia. O controller exige
// que venham todos juntos (nota de versículo) ou nenhum (nota livre).
export const createNoteValidator = vine.compile(
  vine.object({
    bookId: vine.number().min(1).optional(),
    bookName: vine.string().trim().minLength(1).maxLength(100).optional(),
    chapterNumber: vine.number().min(0).optional(),
    verseNumbers: vine.array(vine.number().min(1)).optional(),
    verseText: vine.string().trim().minLength(1).optional(),
    note: vine.string().trim().minLength(1).maxLength(10000),
    font: vine.enum(['default', 'serif', 'mono']).optional(),
    isPrivate: vine.boolean().optional(),
  })
)

export const updateNoteValidator = vine.compile(
  vine.object({
    note: vine.string().trim().minLength(1).maxLength(10000).optional(),
    font: vine.enum(['default', 'serif', 'mono']).optional(),
    isPrivate: vine.boolean().optional(),
  })
)
