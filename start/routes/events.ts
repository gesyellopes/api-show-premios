/*
|--------------------------------------------------------------------------
| Routes — EVENTOS
| prefix: /api/v1
| Leitura: usuários autenticados. Criar/editar: somente admin (manage_events).
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import EventsController from '#controllers/events/events_controller'
import { middleware } from '#start/kernel'

router
  .group(() => {
    router.get('events', [EventsController, 'index'])
    router.get('events/:id', [EventsController, 'show'])

    router
      .group(() => {
        router.post('events', [EventsController, 'store'])
        router.put('events/:id', [EventsController, 'update'])
      })
      .use(middleware.acl({ permission: 'manage_events' }))
  })
  .prefix('/api/v1')
  .use(middleware.auth())
