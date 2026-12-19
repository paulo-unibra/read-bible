import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'user_profile_pictures'

  async up() {
    // A imagem fica em tabela própria para que consultas de usuários não carreguem os bytes.
    this.schema.createTable(this.tableName, (table) => {
      table.integer('user_id').unsigned().notNullable()
      table.string('file_name', 64).notNullable().unique()
      table.string('content_type', 32).notNullable()
      table.specificType('data', 'mediumblob').notNullable()
      table.timestamp('created_at').notNullable().defaultTo(this.now())
      table.primary(['user_id'])
      table.foreign('user_id').references('users.id').onDelete('CASCADE')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
