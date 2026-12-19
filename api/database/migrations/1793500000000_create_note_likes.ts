import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('notes', (table) => {
      table.boolean('is_private').defaultTo(false).alter()
      table.index(['is_private', 'created_at', 'id'])
    })
    this.schema.createTable('note_likes', (table) => {
      table.increments('id')
      table.integer('note_id').unsigned().notNullable().references('notes.id').onDelete('CASCADE')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.timestamp('created_at').notNullable().defaultTo(this.now())
      table.timestamp('read_at').nullable()
      table.unique(['note_id', 'user_id'])
      table.index(['note_id', 'read_at', 'id'])
    })
  }

  async down() {
    this.schema.dropTable('note_likes')
    this.schema.alterTable('notes', (table) => {
      table.dropIndex(['is_private', 'created_at', 'id'])
      table.boolean('is_private').defaultTo(true).alter()
    })
  }
}
