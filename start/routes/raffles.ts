/*
|--------------------------------------------------------------------------
| Routes — RAFFLES
| prefix: /api/v1
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import RafflesController from '#controllers/raffles/raffles_controller'
import RaffleRoundsController from '#controllers/raffles/raffle_rounds_controller'
import TicketsController from '#controllers/tickets/tickets_controller'
import SettingsController from '#controllers/settings/settings_controller'
import { middleware } from '#start/kernel'

router
  .group(() => {
    //All Raffle Round routes
    router.get('raffle/:id/rounds', [RaffleRoundsController, 'roundsByRaffleId'])

    // update/destroy ficam no grupo protegido abaixo (somente admin)
    router.resource('raffle/round', RaffleRoundsController).apiOnly().except(['update', 'destroy'])

    //Call Number
    router.post('raffle/round/call-number/', [RafflesController, 'callNumber'])
    router.post('raffle/round/remove-call-number/', [RafflesController, 'removeCallNumber'])

    //Start round
    router.post('raffle/round/:id/start', [RaffleRoundsController, 'startRound'])

    //End round
    router.post('raffle/round/:id/end', [RaffleRoundsController, 'closeRound'])

    //Configurações do sorteio
    router.get('settings/raffle', [SettingsController, 'showRaffle'])
    router.put('settings/raffle', [SettingsController, 'updateRaffle'])

    //Relatório do sorteio (somente sorteios com todas as rodadas encerradas)
    router.get('raffle/:id/report', [RafflesController, 'report'])

    //Painel do sorteio: estado da rodada (dados, bolas e acertos)
    router.get('raffle/round/:id/panel', [RaffleRoundsController, 'panel'])

    //Export CSV of round tickets
    router.get('raffle/round/:id/export', [RaffleRoundsController, 'exportCsv'])

    router.post('raffle/tickets/upload-csv', [TicketsController, 'uploadCsv'])
    // Listagem, criação e detalhe. Editar e excluir: grupo protegido abaixo
    router.resource('raffle', RafflesController).only(['index', 'store', 'show'])

    // Somente admin: editar e excluir sorteio/rodada (permissão manage_raffles)
    router
      .group(() => {
        router.put('raffle/:id', [RafflesController, 'update'])
        router.delete('raffle/:id', [RafflesController, 'destroy'])
        router.put('raffle/round/:id', [RaffleRoundsController, 'update'])
        router.delete('raffle/round/:id', [RaffleRoundsController, 'destroy'])
      })
      .use([middleware.auth(), middleware.acl({ permission: 'manage_raffles' })])
  })
  .prefix('/api/v1')
