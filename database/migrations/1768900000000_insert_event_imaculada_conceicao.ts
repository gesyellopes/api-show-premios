import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Evento 4 = Imaculada Conceição - Várzea da Palma.
 * Os sorteios e as cartelas da planilha oficial usam event_id = 4.
 * Insere somente se o id 4 não existir (não altera cadastros existentes).
 * O down não remove o evento: ele pode já estar vinculado a sorteios.
 */
export default class extends BaseSchema {
  async up() {
    this.defer(async (db) => {
      const exists = await db.from('event').where('id', 4).first()
      if (exists) return

      const now = new Date()
      await db.table('event').insert({
        id: 4,
        name: 'Imaculada Conceição - Várzea da Palma',
        slug: 'imaculada-conceicao-varzea-da-palma',
        prefix: 'AD',
        quantity_tickets: 7000, // cartelas do evento 4 na tabela auxiliar
        organization_id: 1,
        date: null,
        created_at: now,
        updated_at: now,
      })
    })
  }

  async down() {
    // Dados não são removidos no rollback.
  }
}
