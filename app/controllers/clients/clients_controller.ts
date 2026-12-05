import db from '@adonisjs/lucid/services/db'
import type { HttpContext } from '@adonisjs/core/http'
import Client from '#models/client'
import Tenant from '#models/tenant'

type ClientInput = {
  name?: string
  document?: string | null
  email?: string | null
  phone?: string | null
  city?: string | null
  state?: string | null
  active?: boolean
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function onlyDigits(value: unknown) {
  return String(value ?? '').replace(/\D/g, '')
}

/** Campo presente no corpo (mesmo que vazio) */
function has(body: Record<string, unknown>, key: string) {
  return Object.prototype.hasOwnProperty.call(body, key)
}

function optionalText(value: unknown, max: number): string | null {
  const text = String(value ?? '').trim()
  return text ? text.slice(0, max) : null
}

/**
 * Valida o corpo. Em criação (partial = false) todos os campos são lidos;
 * em edição só os campos enviados são alterados.
 */
function normalize(
  body: Record<string, unknown>,
  partial: boolean
): { data: ClientInput } | { error: string } {
  const out: ClientInput = {}
  const want = (key: string) => !partial || has(body, key)

  if (want('name')) {
    const name = String(body.name ?? '').trim()
    if (!name) return { error: 'name é obrigatório' }
    if (name.length > 150) return { error: 'name deve ter no máximo 150 caracteres' }
    out.name = name
  }

  if (want('document')) {
    const document = onlyDigits(body.document)
    if (document && document.length !== 11 && document.length !== 14) {
      return { error: 'document deve ser um CPF (11 dígitos) ou CNPJ (14 dígitos)' }
    }
    out.document = document || null
  }

  if (want('email')) {
    const email = String(body.email ?? '').trim().toLowerCase()
    if (email && (email.length > 150 || !EMAIL_RE.test(email))) {
      return { error: 'email inválido' }
    }
    out.email = email || null
  }

  if (want('phone')) {
    const phone = onlyDigits(body.phone)
    if (phone.length > 30) return { error: 'phone inválido' }
    out.phone = phone || null
  }

  if (want('city')) {
    out.city = optionalText(body.city, 100)
  }

  if (want('state')) {
    const state = String(body.state ?? '').trim().toUpperCase()
    if (state && !/^[A-Z]{2}$/.test(state)) return { error: 'state deve ter 2 letras (UF)' }
    out.state = state || null
  }

  // Na criação, active é opcional (padrão true na store); na edição, só se enviado
  if (has(body, 'active')) {
    const raw = body.active
    if (raw === true || raw === 'true' || raw === 1 || raw === '1') out.active = true
    else if (raw === false || raw === 'false' || raw === 0 || raw === '0') out.active = false
    else return { error: 'active deve ser true ou false' }
  }

  return { data: out }
}

/** Mapa clientId -> tenantId, usado para devolver o tenant de cada cliente. */
async function tenantIdsByClient(clientIds: number[]) {
  const map = new Map<number, number>()
  if (!clientIds.length) return map

  const tenants = await Tenant.query().whereIn('client_id', clientIds)
  for (const tenant of tenants) {
    if (tenant.clientId !== null) map.set(tenant.clientId, tenant.id)
  }
  return map
}

function serialize(client: Client, tenantId: number | null) {
  return { ...client.serialize(), tenantId }
}

async function documentTaken(document: string, exceptId?: number) {
  const query = Client.query().where('document', document)
  if (exceptId !== undefined) query.whereNot('id', exceptId)
  return (await query.first()) !== null
}

export default class ClientsController {
  /** GET /clients?search= */
  async index({ request }: HttpContext) {
    const search = String(request.input('search') ?? '').trim()

    const query = Client.query().orderBy('name', 'asc')
    if (search) {
      const digits = onlyDigits(search)
      query.where((q) => {
        q.where('name', 'like', `%${search}%`)
        if (digits) q.orWhere('document', 'like', `%${digits}%`)
      })
    }

    const clients = await query
    const tenants = await tenantIdsByClient(clients.map((c) => c.id))

    return {
      success: true,
      data: clients.map((c) => serialize(c, tenants.get(c.id) ?? null)),
    }
  }

  /** GET /clients/:id */
  async show({ params }: HttpContext) {
    const client = await Client.find(params.id)
    if (!client) return { success: false, message: 'Client not found' }

    const tenants = await tenantIdsByClient([client.id])
    return { success: true, data: serialize(client, tenants.get(client.id) ?? null) }
  }

  /**
   * POST /clients
   * body: { name, document?, email?, phone?, city?, state?, active? }
   * Cria o cliente e o tenant vinculado a ele, na mesma transação.
   */
  async store({ request }: HttpContext) {
    const parsed = normalize(request.all(), false)
    if ('error' in parsed) return { success: false, message: parsed.error }

    const { data } = parsed
    if (data.document && (await documentTaken(data.document))) {
      return { success: false, message: 'Já existe um cliente com este documento' }
    }

    try {
      const { client, tenant } = await db.transaction(async (trx) => {
        const client = await Client.create(
          {
            name: data.name!,
            document: data.document ?? null,
            email: data.email ?? null,
            phone: data.phone ?? null,
            city: data.city ?? null,
            state: data.state ?? null,
            active: data.active ?? true,
          },
          { client: trx }
        )

        const tenant = await Tenant.create({ name: client.name, clientId: client.id }, { client: trx })

        return { client, tenant }
      })

      return { success: true, data: serialize(client, tenant.id) }
    } catch (error: any) {
      if (error?.code === 'ER_DUP_ENTRY') {
        return { success: false, message: 'Já existe um cliente com este documento' }
      }
      throw error
    }
  }

  /**
   * PUT /clients/:id
   * body: campos opcionais, iguais ao store. Se o nome mudar, o tenant vinculado acompanha.
   */
  async update({ params, request }: HttpContext) {
    const client = await Client.find(params.id)
    if (!client) return { success: false, message: 'Client not found' }

    const parsed = normalize(request.all(), true)
    if ('error' in parsed) return { success: false, message: parsed.error }

    const { data } = parsed
    if (data.document && (await documentTaken(data.document, client.id))) {
      return { success: false, message: 'Já existe um cliente com este documento' }
    }

    try {
      await db.transaction(async (trx) => {
        client.merge(data)
        await client.useTransaction(trx).save()

        if (data.name !== undefined) {
          await Tenant.query({ client: trx }).where('client_id', client.id).update({ name: client.name })
        }
      })
    } catch (error: any) {
      if (error?.code === 'ER_DUP_ENTRY') {
        return { success: false, message: 'Já existe um cliente com este documento' }
      }
      throw error
    }

    const tenants = await tenantIdsByClient([client.id])
    return { success: true, data: serialize(client, tenants.get(client.id) ?? null) }
  }
}
