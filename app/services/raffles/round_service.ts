import RaffleRound from '#models/raffle_round'
import Raffle from '#models/raffle'
import TicketWhatsappMessage from '#models/ticket_whatsapp_message'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import env from '#start/env'
import SettingsService, { RAFFLE_AUTO_CLOSE_ON_WINNER } from '#services/settings/settings_service'

/*
|--------------------------------------------------------------------------
| Serviço do sorteio
|--------------------------------------------------------------------------
| Fonte da verdade da numeração: tabelas official_cards e official_card_numbers
| (cartelas oficiais AJUDE, 15.000 cartelas, independente de evento).
|
| Identidade da cartela nas tabelas de sorteio: ticket_number (6 dígitos).
| Não usamos mais os IDs das tabelas de tickets, porque os IDs do banco
| principal e do auxiliar não correspondem entre si.
|
| Elegíveis de uma rodada: cartelas validadas (validated = 1) na tabela
| auxiliar TICKETS_AUXILIAR_TABLE. Gravadas na rodada no momento do início.
|
| raffle_round_tickets.ticket_id passa a ser official_cards.id nas rodadas
| iniciadas a partir desta versão. Rodadas antigas mantêm os IDs originais.
*/

const WINNER_HITS = 20
const MIN_BALL = 1
const MAX_BALL = 75
const INSERT_CHUNK = 1000

type StartParams = {
  roundId: number
}

type CallNumberParams = {
  raffleId: number
  roundId: number
  numberToCall: number
}

type RemoveCallNumberParams = {
  raffleId: number
  roundId: number
  numberToCall: number
}

type RoundCheck = { id: number; raffle_id: number; status: string }

export default class RoundService {
  /**
   * Trava a rodada (SELECT ... FOR UPDATE) dentro da transação, para que chamadas
   * concorrentes de número na mesma rodada não dupliquem draw_order nem acertos.
   */
  private static async lockRound(trx: any, roundId: number, raffleId: number) {
    const rows: RoundCheck[] = (
      await trx.rawQuery(
        'SELECT id, raffle_id, status FROM raffle_rounds WHERE id = ? FOR UPDATE',
        [roundId]
      )
    )[0]

    const round = rows[0]
    if (!round) return { error: 'Round not found' as const }
    if (Number(round.raffle_id) !== Number(raffleId)) {
      return { error: 'Round does not belong to this raffle' as const }
    }
    return { round }
  }

  //Exporta TODAS as cartelas oficiais, marcando com X as que não estão elegíveis na rodada
  static async exportRoundTicketsToCSV(roundId: number) {
    const round = await RaffleRound.find(roundId)
    if (!round) {
      return { success: false, message: 'Round not found' }
    }

    // Universo do CSV: as cartelas do evento do sorteio (tabela auxiliar).
    // Marca X nas validadas (validated = 1).
    const raffle = await Raffle.find(round.raffleId)
    if (!raffle) {
      return { success: false, message: 'Raffle not found' }
    }

    const cards: { ticket_number: string; validated: number | null }[] = (
      await db.connection('secondary').rawQuery(
        `SELECT ticket_number, validated
           FROM ${env.get('TICKETS_AUXILIAR_TABLE')}
          WHERE event_id = ?
          ORDER BY ticket_number ASC`,
        [raffle.eventId]
      )
    )[0]

    let csvContent = 'ticket_number,validated\n'
    for (const card of cards) {
      csvContent += `${card.ticket_number},${card.validated === 1 ? 'X' : ''}\n`
    }

    return { success: true, data: csvContent }
  }

  //Encerrar Round: só faz sentido para rodada em andamento
  static async closeRound(params: { roundId: number }) {
    const { roundId } = params

    const round = await RaffleRound.find(roundId)
    if (!round) {
      return { success: false, message: 'Round not found' }
    }
    if (round.status !== 'running') {
      return { success: false, message: `Rodada está ${round.status}, não pode ser encerrada` }
    }

    round.status = 'closed'
    round.decidedAt = DateTime.now()
    await round.save()

    return { success: true, message: 'Round closed successfully' }
  }

  //Iniciar Round: grava as cartelas elegíveis (validadas) como participantes da rodada
  static async startRound(params: StartParams) {
    const { roundId } = params

    const round = await RaffleRound.find(roundId)
    if (!round) {
      return { success: false, message: 'Round not found' }
    }
    if (round.status !== 'scheduled') {
      return { success: false, message: `Rodada está ${round.status}, só rodadas agendadas podem ser iniciadas` }
    }

    //Cartelas validadas na tabela auxiliar (sem filtro de evento: a numeração é oficial)
    const validatedResult: any = await db.connection('secondary').rawQuery(
      `
        SELECT DISTINCT ticket_number
        FROM ${env.get('TICKETS_AUXILIAR_TABLE')}
        WHERE validated = 1
      `
    )
    const validatedNumbers: string[] = (validatedResult[0] || []).map((r: any) =>
      String(r.ticket_number).padStart(6, '0')
    )

    return db.transaction(async (trx) => {
      const locked = await this.lockRound(trx, roundId, round.raffleId)
      if ('error' in locked) return { success: false, message: locked.error }
      if (locked.round.status !== 'scheduled') {
        return { success: false, message: `Rodada está ${locked.round.status}, só rodadas agendadas podem ser iniciadas` }
      }

      //Resolve cada número validado para a cartela oficial (fonte da verdade)
      const officialByNumber = new Map<string, number>()
      for (let i = 0; i < validatedNumbers.length; i += INSERT_CHUNK) {
        const chunk = validatedNumbers.slice(i, i + INSERT_CHUNK)
        const found: any[] = (
          await trx.rawQuery(
            `SELECT id, card_number FROM official_cards WHERE card_number IN (${chunk.map(() => '?').join(',')})`,
            chunk
          )
        )[0]
        for (const row of found) officialByNumber.set(row.card_number, row.id)
      }

      const eligible = [...officialByNumber.entries()]
      const notOfficial = validatedNumbers.length - eligible.length

      const now = new Date()
      for (let i = 0; i < eligible.length; i += INSERT_CHUNK) {
        const chunk = eligible.slice(i, i + INSERT_CHUNK)
        await trx.rawQuery(
          `
            INSERT INTO raffle_round_tickets
              (raffle_id, round_id, ticket_id, ticket_number, eligible, ineligible_reason, created_at, updated_at)
            VALUES ${chunk.map(() => '(?, ?, ?, ?, 1, NULL, ?, ?)').join(',')}
          `,
          chunk.flatMap(([cardNumber, officialId]) => [
            locked.round.raffle_id,
            roundId,
            officialId,
            cardNumber,
            now,
            now,
          ])
        )
      }

      round.useTransaction(trx)
      round.status = 'running'
      round.ticketsCount = eligible.length
      round.startAt = DateTime.fromJSDate(now)
      await round.save()

      return {
        success: true,
        data: {
          roundId,
          raffleId: round.raffleId,
          ticketsCount: eligible.length,
          skippedNotOfficial: notOfficial,
        },
      }
    })
  }

  //Chamar número em uma rodada em andamento
  static async callNumber(params: CallNumberParams) {
    const { raffleId, roundId, numberToCall } = params

    if (!Number.isInteger(numberToCall) || numberToCall < MIN_BALL || numberToCall > MAX_BALL) {
      return { success: false, message: `Número deve estar entre ${MIN_BALL} e ${MAX_BALL}` }
    }

    return db.transaction(async (trx) => {
      const locked = await this.lockRound(trx, roundId, raffleId)
      if ('error' in locked) return { success: false, message: locked.error }
      if (locked.round.status !== 'running') {
        return { success: false, message: `Rodada está ${locked.round.status}, não aceita chamada de número` }
      }

      const alreadyCalled: any[] = (
        await trx.rawQuery(
          'SELECT id FROM raffle_round_called_numbers WHERE round_id = ? AND number = ? LIMIT 1',
          [roundId, numberToCall]
        )
      )[0]
      if (alreadyCalled.length > 0) {
        return { success: false, message: `O número ${numberToCall} já foi chamado neste round` }
      }

      const maxOrder: any[] = (
        await trx.rawQuery(
          'SELECT COALESCE(MAX(draw_order), 0) AS max_order FROM raffle_round_called_numbers WHERE round_id = ?',
          [roundId]
        )
      )[0]
      const drawOrder = Number(maxOrder[0].max_order) + 1
      const now = new Date()

      await trx.rawQuery(
        `
          INSERT INTO raffle_round_called_numbers
            (tenant_id, raffle_id, round_id, number, draw_order, drawn_at, created_at, updated_at)
          VALUES (1, ?, ?, ?, ?, ?, ?, ?)
        `,
        [raffleId, roundId, numberToCall, drawOrder, now, now, now]
      )

      //Cartelas elegíveis que possuem o número chamado
      const affected: any[] = (
        await trx.rawQuery(
          `
            SELECT COUNT(*) AS total
            FROM raffle_round_tickets rrt
            INNER JOIN official_card_numbers ocn
              ON ocn.card_number = rrt.ticket_number AND ocn.value = ?
            WHERE rrt.round_id = ? AND rrt.eligible = 1
          `,
          [numberToCall, roundId]
        )
      )[0]
      const hitsProcessed = Number(affected[0].total)

      //Upsert dos acertos. As colunas de vencedor são avaliadas ANTES de hits_count,
      //assim a comparação usa o valor anterior (sem off-by-one).
      await trx.rawQuery(
        `
          INSERT INTO raffle_round_ticket_hits
            (tenant_id, raffle_id, round_id, ticket_id, ticket_number, hits_count, last_called_number, last_hit_at, is_winner, won_at, created_at, updated_at)
          SELECT 1, rrt.raffle_id, rrt.round_id, rrt.ticket_id, rrt.ticket_number, 1, ?, ?, 0, NULL, ?, ?
          FROM raffle_round_tickets rrt
          INNER JOIN official_card_numbers ocn
            ON ocn.card_number = rrt.ticket_number AND ocn.value = ?
          WHERE rrt.round_id = ? AND rrt.eligible = 1
          ON DUPLICATE KEY UPDATE
            won_at = IF(hits_count + 1 >= ${WINNER_HITS}, COALESCE(won_at, ?), won_at),
            is_winner = IF(hits_count + 1 >= ${WINNER_HITS}, 1, is_winner),
            hits_count = hits_count + 1,
            last_called_number = VALUES(last_called_number),
            last_hit_at = VALUES(last_hit_at),
            updated_at = VALUES(updated_at)
        `,
        [numberToCall, now, now, now, numberToCall, roundId, now]
      )

      const breakdown = await this.buildBreakdown(trx, roundId)

      // Encerramento automático: com ganhador e a configuração marcada, a rodada fecha na mesma transação
      let autoClosed = false
      if (breakdown.isWinner) {
        const autoClose = await SettingsService.getBoolean(RAFFLE_AUTO_CLOSE_ON_WINNER, false, trx)
        if (autoClose) {
          await trx.rawQuery(
            "UPDATE raffle_rounds SET status = 'closed', decided_at = ?, updated_at = ? WHERE id = ? AND status = 'running'",
            [now, now, roundId]
          )
          autoClosed = true
        }
      }

      return {
        success: true,
        data: {
          raffleId,
          roundId,
          calledNumber: numberToCall,
          drawOrder,
          autoClosed,
          ticketHits: {
            raffleId,
            roundId,
            calledNumber: numberToCall,
            hitsProcessed,
            ...breakdown,
          },
        },
      }
    })
  }

  //Desfazer a última chamada de um número: remove o número e recalcula os acertos da rodada do zero
  static async removeCalledNumber(params: RemoveCallNumberParams) {
    const { raffleId, roundId, numberToCall } = params

    return db.transaction(async (trx) => {
      const locked = await this.lockRound(trx, roundId, raffleId)
      if ('error' in locked) return { success: false, message: locked.error }
      if (locked.round.status !== 'running') {
        return { success: false, message: `Rodada está ${locked.round.status}, não aceita alteração de chamadas` }
      }

      const called: any[] = (
        await trx.rawQuery(
          'SELECT id FROM raffle_round_called_numbers WHERE round_id = ? AND number = ? LIMIT 1',
          [roundId, numberToCall]
        )
      )[0]
      if (called.length === 0) {
        return { success: false, message: `O número ${numberToCall} não foi chamado neste round` }
      }

      await trx.rawQuery('DELETE FROM raffle_round_called_numbers WHERE id = ?', [called[0].id])

      //Recalcula os acertos a partir das chamadas restantes (correto mesmo quando a cartela
      //foi acertada por vários números)
      await trx.rawQuery('DELETE FROM raffle_round_ticket_hits WHERE round_id = ?', [roundId])
      await trx.rawQuery(
        `
          INSERT INTO raffle_round_ticket_hits
            (tenant_id, raffle_id, round_id, ticket_id, ticket_number, hits_count, last_called_number, last_hit_at, is_winner, won_at, created_at, updated_at)
          SELECT 1, rrt.raffle_id, rrt.round_id, rrt.ticket_id, rrt.ticket_number,
                 COUNT(*),
                 SUBSTRING_INDEX(GROUP_CONCAT(rcn.number ORDER BY rcn.draw_order DESC), ',', 1),
                 MAX(rcn.drawn_at),
                 IF(COUNT(*) >= ${WINNER_HITS}, 1, 0),
                 IF(COUNT(*) >= ${WINNER_HITS}, MAX(rcn.drawn_at), NULL),
                 NOW(), NOW()
          FROM raffle_round_tickets rrt
          INNER JOIN official_card_numbers ocn ON ocn.card_number = rrt.ticket_number
          INNER JOIN raffle_round_called_numbers rcn
            ON rcn.round_id = rrt.round_id AND rcn.number = ocn.value
          WHERE rrt.round_id = ? AND rrt.eligible = 1
          GROUP BY rrt.raffle_id, rrt.round_id, rrt.ticket_id, rrt.ticket_number
        `,
        [roundId]
      )

      const last: any[] = (
        await trx.rawQuery(
          'SELECT number FROM raffle_round_called_numbers WHERE round_id = ? ORDER BY draw_order DESC LIMIT 1',
          [roundId]
        )
      )[0]

      return {
        success: true,
        data: {
          raffleId,
          roundId,
          removedNumber: numberToCall,
          previousNumber: last[0]?.number ?? null,
        },
      }
    })
  }

  //Distribuição de acertos da rodada (0 a 20) com os números das cartelas
  /**
   * Estado da rodada para a tela do sorteio (painel): dados da rodada,
   * bolas sorteadas em ordem e quantidade de cartelas por número de acertos.
   */
  static async getPanel(params: { raffleId: number; roundId: number }) {
    const { raffleId, roundId } = params

    const round = await RaffleRound.find(roundId)
    if (!round || round.raffleId !== raffleId) {
      return { success: false, message: 'Round not found' }
    }

    const calledRows: any[] = (
      await db.rawQuery(
        'SELECT number, draw_order, drawn_at FROM raffle_round_called_numbers WHERE round_id = ? ORDER BY draw_order ASC',
        [roundId]
      )
    )[0]

    const breakdown = await this.buildBreakdown(db, roundId)

    // Vencedores: cartelas com WINNER_HITS acertos, com o canhoto (ticket_mirror) da tabela auxiliar
    const winnerRows: any[] = (
      await db.rawQuery(
        'SELECT ticket_number FROM raffle_round_ticket_hits WHERE round_id = ? AND hits_count >= ? ORDER BY ticket_number',
        [roundId, WINNER_HITS]
      )
    )[0]
    const winnerNumbers: string[] = winnerRows.map((r: any) => r.ticket_number)

    // Dados da cartela na tabela auxiliar (canhoto e data de validação), igual à tela de Cartelas
    const auxByNumber = new Map<string, { mirror: string | null; validatedOn: string | null }>()
    if (winnerNumbers.length > 0) {
      const auxRows: any[] = (
        await db.connection('secondary').rawQuery(
          `SELECT ticket_number, ticket_mirror, validated_on FROM ${env.get('TICKETS_AUXILIAR_TABLE')} WHERE ticket_number IN (${winnerNumbers.map(() => '?').join(',')})`,
          winnerNumbers
        )
      )[0]
      for (const r of auxRows) {
        auxByNumber.set(r.ticket_number, {
          mirror: r.ticket_mirror ?? null,
          validatedOn: r.validated_on ? new Date(r.validated_on).toISOString() : null,
        })
      }
    }

    // Contato: primeira mensagem validada do WhatsApp (mesma regra da tela de Cartelas)
    const ticketPrefix = env.get('TICKET_PREFIX', 'AD')
    const winners = await Promise.all(
      winnerNumbers.map(async (ticketNumber) => {
        const aux = auxByNumber.get(ticketNumber)
        const message = await TicketWhatsappMessage.query()
          .where('ticket_number', `${ticketPrefix}${ticketNumber}`)
          .where('status', 'VALIDATED')
          .orderBy('created_at', 'asc')
          .first()

        return {
          ticketNumber,
          hits: WINNER_HITS,
          mirror: aux?.mirror ?? null,
          validatedOn: aux?.validatedOn ?? null,
          whatsappSenderNumber: message?.senderNumber ?? null,
          whatsappSenderName: message?.senderName ?? null,
        }
      })
    )

    return {
      success: true,
      data: {
        round: {
          id: round.id,
          raffleId: round.raffleId,
          roundNumber: round.roundNumber,
          description: round.description,
          prize: round.prize,
          status: round.status,
          ticketsCount: round.ticketsCount,
          startAt: round.startAt,
          decidedAt: round.decidedAt,
        },
        calledNumbers: calledRows.map((r: any) => ({
          number: Number(r.number),
          drawOrder: Number(r.draw_order),
          drawnAt: r.drawn_at,
        })),
        isWinner: breakdown.isWinner,
        winners,
        // sem a lista de cartelas: o painel só precisa das quantidades
        hitsBreakdown: breakdown.hitsBreakdown.map((h) => ({ hits: h.hits, count: h.count })),
      },
    }
  }

  private static async buildBreakdown(trx: any, roundId: number) {
    const hitRows: any[] = (
      await trx.rawQuery(
        'SELECT hits_count, ticket_number FROM raffle_round_ticket_hits WHERE round_id = ? ORDER BY ticket_number',
        [roundId]
      )
    )[0]
    const eligibleRows: any[] = (
      await trx.rawQuery(
        'SELECT ticket_number FROM raffle_round_tickets WHERE round_id = ? AND eligible = 1 ORDER BY ticket_number',
        [roundId]
      )
    )[0]

    const byHits = new Map<number, string[]>()
    const withHits = new Set<string>()
    for (const row of hitRows) {
      const hits = Number(row.hits_count)
      withHits.add(row.ticket_number)
      if (!byHits.has(hits)) byHits.set(hits, [])
      byHits.get(hits)!.push(row.ticket_number)
    }

    const zero = eligibleRows
      .map((r: any) => r.ticket_number)
      .filter((n: string) => !withHits.has(n))

    const hitsBreakdown = [
      { hits: 0, count: zero.length, ticketNumbers: zero },
      ...Array.from({ length: WINNER_HITS }, (_, i) => {
        const hits = i + 1
        const numbers = byHits.get(hits) ?? []
        return { hits, count: numbers.length, ticketNumbers: numbers }
      }),
    ]

    return {
      isWinner: hitRows.some((r: any) => Number(r.hits_count) >= WINNER_HITS),
      hitsBreakdown,
    }
  }
}
