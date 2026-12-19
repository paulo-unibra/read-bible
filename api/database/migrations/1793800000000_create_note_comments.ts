import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('tamagoshi_points', (table) => {
      table.decimal('points', 12, 1).unsigned().notNullable().alter()
    })
    this.schema.createTable('note_comments', (table) => {
      table.increments('id')
      table.integer('note_id').unsigned().notNullable().references('notes.id').onDelete('CASCADE')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.string('body', 1000).notNullable()
      table.timestamp('created_at').notNullable().defaultTo(this.now())
      table.index(['note_id', 'id'])
    })
  }

  async down() {
    this.schema.dropTable('note_comments')
    this.defer(async (db) => { await db.from('tamagoshi_points').where('source', 'note_comment').delete() })
    this.schema.alterTable('tamagoshi_points', (table) => {
      table.integer('points').unsigned().notNullable().alter()
    })
  }
}
