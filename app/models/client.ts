import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export default class Client extends BaseModel {
  static table = 'client'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare document: string | null

  @column()
  declare email: string | null

  @column()
  declare phone: string | null

  @column()
  declare city: string | null

  @column()
  declare state: string | null

  @column()
  declare active: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}
