import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export default class Tenant extends BaseModel {
  static table = 'tenant'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  /** Cliente (organizador) dono deste tenant. Nulo para tenants anteriores ao cadastro de clientes. */
  @column({ columnName: 'client_id' })
  declare clientId: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoUpdate: true })
  declare updatedAt: DateTime
}
