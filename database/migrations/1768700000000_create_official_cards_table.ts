import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Cartelas oficiais (fonte da verdade da numeração).
 * Independente de evento: cada número de cartela (6 dígitos) tem sempre os mesmos 20 valores.
 * Populada por database/seeders/official_cards_seeder.ts a partir de database/data/official_cards.csv.
 */
export default class CreateOfficialCardsTable extends BaseSchema {
  protected tableName = 'official_cards'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.bigIncrements('id')
      table.string('card_number', 6).notNullable().unique()
      table.string('qr_code', 255).nullable()
      table.dateTime('created_at').notNullable()
      table.dateTime('updated_at').notNullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
