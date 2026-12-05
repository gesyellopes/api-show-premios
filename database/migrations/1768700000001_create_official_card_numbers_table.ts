import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Os 20 números de cada cartela oficial: letras A J U D E (AJUDE), posições 1 a 4.
 * Uma linha por (cartela, letra, posição). Índice (value, card_number) para achar,
 * rapidamente, quais cartelas possuem a bola sorteada.
 */
export default class CreateOfficialCardNumbersTable extends BaseSchema {
  protected tableName = 'official_card_numbers'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.bigIncrements('id')
      table.string('card_number', 6).notNullable()
      table.enu('letter', ['A', 'J', 'U', 'D', 'E']).notNullable()
      table.tinyint('position').unsigned().notNullable()
      table.tinyint('value').unsigned().notNullable()
      table.dateTime('created_at').notNullable()
      table.dateTime('updated_at').notNullable()

      table.unique(['card_number', 'letter', 'position'], { indexName: 'uq_official_card_position' })
      table.index(['value', 'card_number'], 'idx_official_card_value')
      table.check('value BETWEEN 1 AND 75', undefined, 'chk_official_card_value_1_75')
      table.check('position BETWEEN 1 AND 4', undefined, 'chk_official_card_position_1_4')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
