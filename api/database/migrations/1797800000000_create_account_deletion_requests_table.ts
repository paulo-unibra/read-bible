import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('account_deletion_requests', (table) => {
      table.increments('id')
      table.string('email', 254).nullable().unique()
      table.timestamp('created_at').notNullable().defaultTo(this.now())
      table.timestamp('closed_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable('account_deletion_requests')
  }
}
