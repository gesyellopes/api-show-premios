/*
|--------------------------------------------------------------------------
| Routes — CLIENTES (organizadores dos shows; cada um tem um tenant)
| prefix: /api/v1
| Leitura: usuários autenticados. Criar/editar: somente admin (manage_clients).
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import ClientsController from '#controllers/clients/clients_controller'
import { middleware } from '#start/kernel'

router
  .group(() => {
    router.get('clients', [ClientsController, 'index'])
    router.get('clients/:id', [ClientsController, 'show'])

    router
      .group(() => {
        router.post('clients', [ClientsController, 'store'])
        router.put('clients/:id', [ClientsController, 'update'])
      })
      .use(middleware.acl({ permission: 'manage_clients' }))
  })
  .prefix('/api/v1')
  .use(middleware.auth())
