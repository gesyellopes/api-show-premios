import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Vincula cada tenant ao cliente (organizador) correspondente.
 * A tabela `tenant` não é criada por migrations deste projeto; por isso a
 * migration só altera a tabela se ela existir. Sem FK de propósito: o tipo
 * da coluna tenant.id não é conhecido aqui e uma FK incompatível quebraria o deploy.
 * tenant.client_id fica nulo para tenants criados antes deste vínculo (ex.: tenant 1).
 */
export default class extends BaseSchema {
  protected tableName = 'tenant'

  async up() {
    if (!(await this.schema.hasTable(this.tableName))) return

    if (await this.schema.hasColumn(this.tableName, 'client_id')) return

    this.schema.alterTable(this.tableName, (table) => {
      table.bigInteger('client_id').unsigned().nullable().index()
    })
  }

  async down() {
    if (!(await this.schema.hasTable(this.tableName))) return

    if (!(await this.schema.hasColumn(this.tableName, 'client_id'))) return

    this.schema.alterTable(this.tableName, (table) => {
      table.dropIndex(['client_id'])
      table.dropColumn('client_id')
    })
  }
}
