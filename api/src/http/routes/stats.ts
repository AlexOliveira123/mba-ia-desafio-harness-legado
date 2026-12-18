import { Router } from 'express'
import { Auth, requireRole } from '../middlewares/auth'
import type { StatsService } from '../../services/stats-service'

export function createStatsRouter(stats: StatsService, auth: Auth) {
  const router = Router()

  router.get('/', auth.requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      res.json(await stats.summary())
    } catch (err) {
      next(err)
    }
  })

  return router
}
