import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Clientes = organizadores dos shows de prêmios.
 * Cada cliente tem um tenant vinculado (tenant.client_id), criado junto pelo ClientsController.
 */
export default class extends BaseSchema {
  protected tableName = 'client'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.bigIncrements('id')

      table.string('name', 150).notNullable()
      table.string('document', 20).nullable().unique()
      table.string('email', 150).nullable()
      table.string('phone', 30).nullable()
      table.string('city', 100).nullable()
      table.string('state', 2).nullable()

      table.boolean('active').notNullable().defaultTo(true)

      table.timestamp('created_at').nullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
