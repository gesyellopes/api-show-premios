import db from '@adonisjs/lucid/services/db'

/** Chaves de configuração conhecidas */
export const RAFFLE_AUTO_CLOSE_ON_WINNER = 'raffle.auto_close_on_winner'

/**
 * Leitura/gravação de configurações (tabela app_settings).
 * `client` permite ler dentro de uma transação (ex.: trx do sorteio).
 */
export default class SettingsService {
  static async getBoolean(key: string, fallback = false, client: any = db): Promise<boolean> {
    const rows: any[] = (
      await client.rawQuery('SELECT `value` FROM app_settings WHERE `key` = ? LIMIT 1', [key])
    )[0]

    if (rows.length === 0) return fallback
    return rows[0].value === 'true'
  }

  static async setBoolean(key: string, value: boolean): Promise<void> {
    await db.rawQuery(
      `INSERT INTO app_settings (\`key\`, \`value\`, created_at, updated_at)
       VALUES (?, ?, NOW(), NOW())
       ON DUPLICATE KEY UPDATE \`value\` = VALUES(\`value\`), updated_at = NOW()`,
      [key, value ? 'true' : 'false']
    )
  }
}
