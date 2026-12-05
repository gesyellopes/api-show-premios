import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { randomInt } from 'node:crypto'
import User from '#models/user'

/**
 * Cria (ou atualiza, pelo WhatsApp) os usuários que antes eram mockados no dashboard.
 * Gera uma senha aleatória para cada um e imprime UMA vez no terminal.
 *
 * Uso: node ace users:seed
 */

const SEED_USERS = [
  { name: 'Thiago Ribeiro', whatsapp: '5538988447177', role: 'admin' },
  { name: 'Secretaria Paroquial', whatsapp: '5538988272189', role: 'manager' },
  { name: 'Padre Matusalém', whatsapp: '5538998277335', role: 'manager' },
]

const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function generatePassword(length = 12) {
  let out = ''
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)]
  return out
}

export default class SeedUsers extends BaseCommand {
  static commandName = 'users:seed'
  static description = 'Cria/atualiza os usuários iniciais (admin/manager) com senhas aleatórias'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    const results: { name: string; whatsapp: string; role: string; password: string }[] = []

    for (const seed of SEED_USERS) {
      const password = generatePassword()
      let user = await User.findBy('whatsapp', seed.whatsapp)

      if (user) {
        user.merge({ name: seed.name, role: seed.role })
        user.password = password // hash feito pelo hook do withAuthFinder
        await user.save()
        this.logger.info(`Atualizado: ${seed.name}`)
      } else {
        user = await User.create({
          name: seed.name,
          whatsapp: seed.whatsapp,
          role: seed.role,
          password,
        })
        this.logger.info(`Criado: ${seed.name}`)
      }

      results.push({ name: seed.name, whatsapp: seed.whatsapp, role: seed.role, password })
    }

    this.logger.success('Usuários prontos. Guarde as senhas abaixo (não serão exibidas de novo):')
    for (const r of results) {
      console.log(`  ${r.name} | WhatsApp: ${r.whatsapp} | role: ${r.role} | senha: ${r.password}`)
    }
  }
}
