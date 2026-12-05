/*
|--------------------------------------------------------------------------
| Routes — USERS (core / master data)
| prefix: /api/v1
| Somente usuários autenticados com permissão `manage_users` (role admin).
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import UsersController from '#controllers/users/users_controller'
import { middleware } from '#start/kernel'

router
  .group(() => {
    router.resource('users', UsersController).apiOnly()
  })
  .prefix('/api/v1')
  .use([middleware.auth(), middleware.acl({ permission: 'manage_users' })])
