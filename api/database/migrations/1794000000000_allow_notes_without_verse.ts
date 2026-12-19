import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'notes'

  async up() {
    // Nota livre = sem livro, capítulo nem versículo (book_id nulo e verse_numbers = []).
    this.schema.alterTable(this.tableName, (table) => {
      table.integer('book_id').nullable().alter()
      table.string('book_name', 100).nullable().alter()
      table.integer('chapter_number').nullable().alter()
      table.text('verse_text').nullable().alter()
      table.index(['book_id', 'is_private', 'community_hidden'])
    })
  }

  async down() {
    // Notas livres não cabem no esquema antigo, então são removidas antes de restaurar as colunas.
    this.defer(async (db) => {
      await db.from(this.tableName).whereNull('book_id').delete()
    })
    this.schema.alterTable(this.tableName, (table) => {
      table.dropIndex(['book_id', 'is_private', 'community_hidden'])
      table.integer('book_id').notNullable().alter()
      table.string('book_name', 100).notNullable().alter()
      table.integer('chapter_number').notNullable().alter()
      table.text('verse_text').notNullable().alter()
    })
  }
}
