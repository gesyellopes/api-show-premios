import type { HttpContext } from '@adonisjs/core/http'
import SettingsService, { RAFFLE_AUTO_CLOSE_ON_WINNER } from '#services/settings/settings_service'

export default class SettingsController {
  /**
   * GET /settings/raffle
   * Configurações de sorteio.
   */
  async showRaffle() {
    const autoCloseOnWinner = await SettingsService.getBoolean(RAFFLE_AUTO_CLOSE_ON_WINNER, false)
    return { success: true, data: { autoCloseOnWinner } }
  }

  /**
   * PUT /settings/raffle
   * body: { auto_close_on_winner: boolean }
   */
  async updateRaffle({ request }: HttpContext) {
    const value = request.input('auto_close_on_winner')
    if (typeof value !== 'boolean') {
      return { success: false, message: 'auto_close_on_winner must be boolean' }
    }

    await SettingsService.setBoolean(RAFFLE_AUTO_CLOSE_ON_WINNER, value)
    return { success: true, data: { autoCloseOnWinner: value } }
  }
}
