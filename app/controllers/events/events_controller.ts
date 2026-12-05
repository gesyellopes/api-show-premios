import type { HttpContext } from '@adonisjs/core/http'
import Event from '#models/event'
import { DateTime } from 'luxon'

const DEFAULT_ORGANIZATION_ID = 1

function slugify(text: string) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/** Data opcional. Retorna null (vazio), DateTime ou 'invalid'. */
function parseDate(value: unknown): DateTime | null | 'invalid' {
  if (value === null || value === undefined || value === '') return null
  const dt = DateTime.fromISO(String(value))
  return dt.isValid ? dt : 'invalid'
}

export default class EventsController {
  /** GET /events */
  async index() {
    const events = await Event.query().orderBy('id', 'asc')
    return { success: true, data: events }
  }

  /** GET /events/:id */
  async show({ params }: HttpContext) {
    const event = await Event.find(params.id)
    if (!event) return { success: false, message: 'Event not found' }
    return { success: true, data: event }
  }

  /** POST /events  body: { name, date?, prefix?, quantity_tickets? } */
  async store({ request }: HttpContext) {
    const name = String(request.input('name') ?? '').trim()
    if (!name) return { success: false, message: 'name is required' }

    const date = parseDate(request.input('date'))
    if (date === 'invalid') return { success: false, message: 'Invalid date' }

    const prefix = String(request.input('prefix') ?? 'AD').trim().toUpperCase() || 'AD'
    const quantity = Number(request.input('quantity_tickets') ?? 0)
    if (!Number.isInteger(quantity) || quantity < 0) {
      return { success: false, message: 'quantity_tickets must be a non-negative integer' }
    }

    const event = await Event.create({
      name,
      slug: await this.uniqueSlug(name),
      prefix,
      quantityTickets: quantity,
      organizationId: DEFAULT_ORGANIZATION_ID,
      date,
    })

    return { success: true, data: event }
  }

  /** PUT /events/:id  body: { name?, date?, prefix?, quantity_tickets? } (slug não muda) */
  async update({ params, request }: HttpContext) {
    const event = await Event.find(params.id)
    if (!event) return { success: false, message: 'Event not found' }

    if (has(request, 'name')) {
      const name = String(request.input('name') ?? '').trim()
      if (!name) return { success: false, message: 'name is required' }
      event.name = name
    }

    if (has(request, 'date')) {
      const date = parseDate(request.input('date'))
      if (date === 'invalid') return { success: false, message: 'Invalid date' }
      event.date = date
    }

    if (has(request, 'prefix')) {
      event.prefix = String(request.input('prefix') ?? '').trim().toUpperCase() || 'AD'
    }

    if (has(request, 'quantity_tickets')) {
      const quantity = Number(request.input('quantity_tickets'))
      if (!Number.isInteger(quantity) || quantity < 0) {
        return { success: false, message: 'quantity_tickets must be a non-negative integer' }
      }
      event.quantityTickets = quantity
    }

    await event.save()
    return { success: true, data: event }
  }

  private async uniqueSlug(name: string) {
    const base = slugify(name) || 'evento'
    let slug = base
    let i = 2
    while (await Event.query().where('slug', slug).first()) {
      slug = `${base}-${i++}`
    }
    return slug
  }
}

/** Campo presente no corpo (mesmo que vazio) */
function has(request: HttpContext['request'], key: string) {
  return Object.prototype.hasOwnProperty.call(request.all(), key)
}
