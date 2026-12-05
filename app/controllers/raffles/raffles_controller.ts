import type { HttpContext } from '@adonisjs/core/http'
import Raffle, { type RaffleStatus } from '#models/raffle'
import RaffleRound from '#models/raffle_round'
import db from '@adonisjs/lucid/services/db'
import RoundService from '#services/raffles/round_service'

const DEFAULT_TENANT_ID = 1

const ALLOWED_STATUS: RaffleStatus[] = [
  'draft',
  'active',
  'completed',
  'canceled',
  'test',
]

export default class RafflesController {
  /**
   * GET /raffles
   */
  async index() {
    const raffles = await Raffle.query()
      .where('tenant_id', DEFAULT_TENANT_ID)
      .orderBy('id', 'desc')

    // canReport: sorteio com rodadas e todas encerradas (relatório disponível)
    const ids = raffles.map((r) => r.id)
    const counts: any[] = ids.length
      ? (
          await db.rawQuery(
            `SELECT raffle_id, COUNT(*) AS total, SUM(status = 'closed') AS closed
               FROM raffle_rounds WHERE raffle_id IN (${ids.map(() => '?').join(',')})
              GROUP BY raffle_id`,
            ids
          )
        )[0]
      : []
    const countByRaffle = new Map(counts.map((c: any) => [Number(c.raffle_id), c]))

    const data = raffles.map((r) => {
      const c = countByRaffle.get(r.id)
      const total = Number(c?.total ?? 0)
      const closed = Number(c?.closed ?? 0)
      return { ...r.serialize(), canReport: total > 0 && closed === total }
    })

    return { success: true, data }
  }

  /**
   * GET /raffle/:id/report
   * Dados completos do relatório: todas as rodadas (encerradas) com início, término,
   * concorrentes, ganhadores e a ordem de todas as bolas sorteadas.
   */
  async report({ params }: HttpContext) {
    const raffle = await Raffle.query()
      .where('tenant_id', DEFAULT_TENANT_ID)
      .where('id', params.id)
      .first()
    if (!raffle) return { success: false, message: 'Raffle not found' }

    const rounds = await RaffleRound.query().where('raffle_id', raffle.id).orderBy('round_number', 'asc')
    if (rounds.length === 0) return { success: false, message: 'Sorteio sem rodadas' }
    if (rounds.some((r) => r.status !== 'closed')) {
      return { success: false, message: 'Todas as rodadas precisam estar encerradas para gerar o relatório' }
    }

    const panels: any[] = await Promise.all(
      rounds.map((r) => RoundService.getPanel({ raffleId: raffle.id, roundId: r.id }))
    )
    const failed = panels.find((p) => !p.success)
    if (failed) return failed

    return {
      success: true,
      data: {
        raffle: {
          id: raffle.id,
          name: raffle.name,
          eventId: raffle.eventId,
          eventDate: raffle.eventDate,
        },
        generatedAt: new Date().toISOString(),
        rounds: panels.map((p) => ({
          ...p.data.round,
          calledNumbers: p.data.calledNumbers,
          winners: p.data.winners,
        })),
      },
    }
  }

  /**
   * POST /raffles
   * body: { event_id, name, event_date, status?, ruleset?,
   *         rounds: [{ description?, prize }] }
   * Cria o sorteio e suas rodadas em uma única transação.
   * O número de cada rodada é sequencial (1, 2, 3...) conforme a ordem enviada.
   */
  async store({ request }: HttpContext) {
    const payload = request.only([
      'event_id',
      'name',
      'status',
      'event_date',
      'ruleset',
      'rounds',
    ])

    const eventId = Number(payload.event_id)
    const name = String(payload.name ?? '').trim()
    const status = (payload.status ?? 'draft') as RaffleStatus
    const eventDate = payload.event_date

    if (!eventId) return { success: false, message: 'event_id is required' }
    if (!name) return { success: false, message: 'name is required' }
    if (!eventDate) return { success: false, message: 'event_date is required' }
    if (!ALLOWED_STATUS.includes(status)) {
      return { success: false, message: 'Invalid status' }
    }

    const inputRounds = Array.isArray(payload.rounds) ? payload.rounds : []
    if (inputRounds.length === 0) {
      return { success: false, message: 'At least one round is required' }
    }

    const roundsData: { roundNumber: number; description: string | null; prize: string }[] = []
    for (const [index, round] of inputRounds.entries()) {
      const prize = String(round?.prize ?? '').trim()
      if (!prize) {
        return { success: false, message: `Rodada ${index + 1}: a premiação é obrigatória` }
      }
      const description = String(round?.description ?? '').trim()
      roundsData.push({
        roundNumber: index + 1,
        description: description || null,
        prize,
      })
    }

    const result = await db.transaction(async (trx) => {
      const raffle = await Raffle.create(
        {
          tenantId: DEFAULT_TENANT_ID,
          eventId,
          name,
          status,
          eventDate,
          ruleset: payload.ruleset ?? null,
        },
        { client: trx }
      )

      const rounds = await RaffleRound.createMany(
        roundsData.map((r) => ({
          raffleId: raffle.id,
          roundNumber: r.roundNumber,
          description: r.description,
          prize: r.prize,
          status: 'scheduled' as const,
          ticketsCount: null,
          startAt: null,
          decidedAt: null,
        })),
        { client: trx }
      )

      return { raffle, rounds }
    })

    return {
      success: true,
      data: { ...result.raffle.serialize(), rounds: result.rounds.map((r) => r.serialize()) },
    }
  }

  /**
   * GET /raffles/:id
   */
  async show({ params }: HttpContext) {
    const raffle = await Raffle.query()
      .where('tenant_id', DEFAULT_TENANT_ID)
      .where('id', params.id)
      .first()

    if (!raffle) {
      return { success: false, message: 'Raffle not found' }
    }

    return { success: true, data: raffle }
  }

  /**
   * PUT /raffles/:id
   */
  async update({ params, request }: HttpContext) {
    const raffle = await Raffle.query()
      .where('tenant_id', DEFAULT_TENANT_ID)
      .where('id', params.id)
      .first()

    if (!raffle) {
      return { success: false, message: 'Raffle not found' }
    }

    const payload = request.only([
      'event_id',
      'name',
      'status',
      'event_date',
      'ruleset',
    ])

    if (payload.event_id !== undefined) raffle.eventId = Number(payload.event_id)
    if (payload.name !== undefined) raffle.name = String(payload.name).trim()

    if (payload.status !== undefined) {
      const nextStatus = payload.status as RaffleStatus
      if (!ALLOWED_STATUS.includes(nextStatus)) {
        return { success: false, message: 'Invalid status' }
      }
      raffle.status = nextStatus
    }

    if (payload.event_date !== undefined) raffle.eventDate = payload.event_date
    if (payload.ruleset !== undefined) raffle.ruleset = payload.ruleset ?? null

    await raffle.save()

    return { success: true, data: raffle }
  }

  /**
   * DELETE /raffles/:id
   */
  async destroy({ params }: HttpContext) {
    const raffle = await Raffle.query()
      .where('tenant_id', DEFAULT_TENANT_ID)
      .where('id', params.id)
      .first()

    if (!raffle) {
      return { success: false, message: 'Raffle not found' }
    }

    const started = await RaffleRound.query()
      .where('raffle_id', raffle.id)
      .whereNot('status', 'scheduled')
      .first()
    if (started) {
      return {
        success: false,
        message: 'Sorteio com rodada iniciada ou encerrada não pode ser excluído',
      }
    }

    // Só existem rodadas agendadas (sem cartelas, bolas ou acertos), então podem ser removidas com o sorteio
    await db.transaction(async (trx) => {
      await RaffleRound.query({ client: trx }).where('raffle_id', raffle.id).delete()
      await raffle.useTransaction(trx).delete()
    })

    return { success: true, message: 'Raffle deleted successfully' }
  }


  //Essa função eu irei chamar um número para um round específico. É nela que efetivamente chama o sorteio

  async callNumber({ request }: HttpContext) {

    const paylod = {
        raffleId: Number(request.input('raffle_id')),
        roundId: Number(request.input('round_id')),
        numberToCall: Number(request.input('called_number')),
        drawOrder: Number(request.input('draw_order')) || 0,
    }

    if (!paylod.raffleId) {
      return { success: false, message: 'Invalid raffle ID' }
    }

    if (!paylod.roundId) {
      return { success: false, message: 'Invalid round ID' }
    }

    if (!paylod.numberToCall) {
      return { success: false, message: 'Number to call is required' }
    }

    //Chamo o serviço que faz a lógica de chamada do número
    const result = await RoundService.callNumber(paylod);

    return result;
    
  }


  async removeCallNumber({ request }: HttpContext) {

    const paylod = {
        raffleId: Number(request.input('raffle_id')),
        roundId: Number(request.input('round_id')),
        numberToCall: Number(request.input('called_number')),
    }

    if (!paylod.raffleId) {
      return { success: false, message: 'Invalid raffle ID' }
    }

    if (!paylod.roundId) {
      return { success: false, message: 'Invalid round ID' }
    }

    if (!paylod.numberToCall) {
      return { success: false, message: 'Number to call is required' }
    }

    //Chamo o serviço que faz a lógica de chamada do número
    const result = await RoundService.removeCalledNumber(paylod);

    return result;
    
  }

}
