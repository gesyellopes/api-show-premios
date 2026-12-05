import { BaseSeeder } from '@adonisjs/lucid/seeders'
import db from '@adonisjs/lucid/services/db'
import fs from 'node:fs/promises'
import path from 'node:path'

/**
 * Carrega as cartelas oficiais a partir de database/data/official_cards.csv
 * (gerado por database/data/build_official_cards_csv.py a partir da planilha oficial).
 *
 * Idempotente: pode rodar de novo; atualiza o que já existe (ON DUPLICATE KEY UPDATE).
 * Comando: node ace db:seed --files database/seeders/official_cards_seeder.ts
 */

const CSV_PATH = path.join(process.cwd(), 'database/data/official_cards.csv')
const LETTERS = ['A', 'J', 'U', 'D', 'E'] as const
const POSITIONS = [1, 2, 3, 4]
const CARDS_CHUNK = 500 // 500 cartelas => 10.000 linhas de números por lote

function parseCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') {
        quoted = false
      } else {
        cur += ch
      }
    } else if (ch === '"') {
      quoted = true
    } else if (ch === ',') {
      out.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur)
  return out
}

export default class extends BaseSeeder {
  async run() {
    const content = await fs.readFile(CSV_PATH, 'utf-8')
    const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0)
    const [header, ...body] = lines
    const cols = parseCsvLine(header)

    const expected = ['card_number', 'qr_code', ...LETTERS.flatMap((l) => POSITIONS.map((p) => `${l}${p}`))]
    if (cols.length !== expected.length || cols.some((c, i) => c !== expected[i])) {
      throw new Error('Cabeçalho do official_cards.csv inválido. Regere com build_official_cards_csv.py')
    }

    const cards: { card_number: string; qr_code: string | null; numbers: { letter: string; position: number; value: number }[] }[] = []
    for (const line of body) {
      const v = parseCsvLine(line)
      const cardNumber = v[0].trim().padStart(6, '0')
      const numbers: { letter: string; position: number; value: number }[] = []
      let idx = 2
      for (const letter of LETTERS) {
        for (const position of POSITIONS) {
          const value = Number(v[idx++])
          if (!Number.isInteger(value) || value < 1 || value > 75) {
            throw new Error(`Valor inválido na cartela ${cardNumber}: ${letter}${position}=${v[idx - 1]}`)
          }
          numbers.push({ letter, position, value })
        }
      }
      cards.push({ card_number: cardNumber, qr_code: v[1] || null, numbers })
    }

    const now = new Date()
    await db.transaction(async (trx) => {
      for (let i = 0; i < cards.length; i += CARDS_CHUNK) {
        const chunk = cards.slice(i, i + CARDS_CHUNK)

        await trx.rawQuery(
          `INSERT INTO official_cards (card_number, qr_code, created_at, updated_at)
           VALUES ${chunk.map(() => '(?, ?, ?, ?)').join(',')}
           ON DUPLICATE KEY UPDATE qr_code = VALUES(qr_code), updated_at = VALUES(updated_at)`,
          // qr_code pode ser NULL; o tipo de binding do Lucid não declara null, por isso o cast
          chunk.flatMap((c) => [c.card_number, c.qr_code, now, now]) as any[]
        )

        const numberRows = chunk.flatMap((c) => c.numbers.map((n) => [c.card_number, n.letter, n.position, n.value]))
        await trx.rawQuery(
          `INSERT INTO official_card_numbers (card_number, letter, position, value, created_at, updated_at)
           VALUES ${numberRows.map(() => '(?, ?, ?, ?, ?, ?)').join(',')}
           ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)`,
          numberRows.flatMap((r) => [...r, now, now])
        )
      }
    })

    console.log(`Cartelas oficiais carregadas: ${cards.length}`)
  }
}
