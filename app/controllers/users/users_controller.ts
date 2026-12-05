import User from '#models/user'
import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'

// Roles que podem ser atribuídos pelo painel de usuários
export const PANEL_ROLES = ['admin', 'manager'] as const

const MIN_PASSWORD_LENGTH = 6

function normalizeWhatsapp(input: unknown): string {
  let digits = String(input ?? '').replace(/\D/g, '')
  if (!digits.startsWith('55')) digits = '55' + digits
  return digits
}

function validateRole(role: unknown): string | null {
  return (PANEL_ROLES as readonly string[]).includes(String(role)) ? String(role) : null
}

export default class UsersController {
  async index({ request }: HttpContext) {
    const page = request.input('page', 1)
    const limit = request.input('limit', 50)

    return User.query()
      .select('id', 'name', 'whatsapp', 'role', 'tenant_id', 'created_at')
      .orderBy('name', 'asc')
      .paginate(page, limit)
  }

  async store({ request, response }: HttpContext) {
    const name = String(request.input('name') ?? '').trim()
    const whatsapp = normalizeWhatsapp(request.input('whatsapp'))
    const password = String(request.input('password') ?? '')
    const role = validateRole(request.input('role'))

    if (!name) return response.badRequest({ message: 'Nome é obrigatório.' })
    if (whatsapp.length < 12) return response.badRequest({ message: 'WhatsApp inválido.' })
    if (password.length < MIN_PASSWORD_LENGTH) {
      return response.badRequest({ message: `A senha deve ter ao menos ${MIN_PASSWORD_LENGTH} caracteres.` })
    }
    if (!role) return response.badRequest({ message: 'Role inválido.' })

    const exists = await User.findBy('whatsapp', whatsapp)
    if (exists) return response.conflict({ message: 'Já existe um usuário com esse WhatsApp.' })

    // Senha é enviada em texto puro: o hook do withAuthFinder faz o hash ao salvar.
    const user = await User.create({
      name,
      whatsapp,
      password,
      role,
      tenantId: request.input('tenant_id') ?? null,
    })

    return response.created(user.serialize())
  }

  async show({ params }: HttpContext) {
    return User.findOrFail(params.id)
  }

  async update({ params, request, response, auth }: HttpContext) {
    const user = await User.findOrFail(params.id)
    const actor = auth.use('api').user!

    if (request.input('name') !== undefined) {
      const name = String(request.input('name') ?? '').trim()
      if (!name) return response.badRequest({ message: 'Nome é obrigatório.' })
      user.name = name
    }

    if (request.input('whatsapp') !== undefined) {
      const whatsapp = normalizeWhatsapp(request.input('whatsapp'))
      if (whatsapp.length < 12) return response.badRequest({ message: 'WhatsApp inválido.' })
      const clash = await User.query().where('whatsapp', whatsapp).whereNot('id', user.id).first()
      if (clash) return response.conflict({ message: 'Já existe um usuário com esse WhatsApp.' })
      user.whatsapp = whatsapp
    }

    if (request.input('role') !== undefined) {
      const role = validateRole(request.input('role'))
      if (!role) return response.badRequest({ message: 'Role inválido.' })
      if (user.id === actor.id && role !== 'admin') {
        return response.badRequest({ message: 'Você não pode remover o próprio acesso de admin.' })
      }
      user.role = role
    }

    if (request.input('password')) {
      const password = String(request.input('password'))
      if (password.length < MIN_PASSWORD_LENGTH) {
        return response.badRequest({ message: `A senha deve ter ao menos ${MIN_PASSWORD_LENGTH} caracteres.` })
      }
      user.password = password // hash feito pelo hook do withAuthFinder
    }

    user.updatedAt = DateTime.now()
    await user.save()

    return user
  }

  async destroy({ params, response, auth }: HttpContext) {
    const user = await User.findOrFail(params.id)
    if (user.id === auth.use('api').user!.id) {
      return response.badRequest({ message: 'Você não pode remover a própria conta.' })
    }

    await user.delete()

    return response.noContent()
  }
}
