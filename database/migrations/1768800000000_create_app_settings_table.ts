import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Configurações gerais do sistema (chave/valor).
 * Ex.: raffle.auto_close_on_winner = 'true' | 'false'
 */
export default class extends BaseSchema {
  protected tableName = 'app_settings'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.string('key', 100).primary()
      table.text('value').notNullable()
      table.timestamp('created_at').nullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
