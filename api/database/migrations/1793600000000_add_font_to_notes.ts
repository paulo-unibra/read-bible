import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('notes', (table) => {
      table.string('font', 16).notNullable().defaultTo('default')
    })
  }

  async down() {
    this.schema.alterTable('notes', (table) => table.dropColumn('font'))
  }
}
