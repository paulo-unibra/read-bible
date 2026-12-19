import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('notes', (table) => {
      table.boolean('community_hidden').notNullable().defaultTo(false)
    })
    this.schema.createTable('note_reports', (table) => {
      table.increments('id')
      table.integer('note_id').unsigned().notNullable().references('notes.id').onDelete('CASCADE')
      table.integer('reporter_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.string('revision', 64).notNullable()
      table.string('reason', 20).notNullable()
      table.timestamp('created_at').notNullable().defaultTo(this.now())
      table.unique(['note_id', 'revision', 'reporter_id'])
    })
    this.schema.createTable('note_reviews', (table) => {
      table.increments('id')
      table.integer('note_id').unsigned().notNullable().references('notes.id').onDelete('CASCADE')
      table.string('revision', 64).notNullable()
      table.timestamp('review_at').nullable()
      table.integer('attempts').unsigned().notNullable().defaultTo(0)
      table.string('reviewed_reasons', 160).notNullable().defaultTo('')
      table.string('confirmed_reason', 20).nullable()
      table.unique(['note_id', 'revision'])
      table.index(['review_at', 'id'])
    })
  }

  async down() {
    this.schema.dropTable('note_reviews')
    this.schema.dropTable('note_reports')
    this.schema.alterTable('notes', (table) => table.dropColumn('community_hidden'))
  }
}
