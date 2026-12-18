import express from 'express'
import cors from 'cors'
import { createAuth } from './middlewares/auth'
import { createHealthRouter } from './routes/health'
import { createAuthRouter } from './routes/auth'
import { createTicketRouter } from './routes/tickets'
import { createAttachmentRouter } from './routes/attachments'
import { createStatsRouter } from './routes/stats'
import { errorHandler, notFoundHandler } from './errors'
import type { AttachmentService } from '../services/attachment-service'
import type { AuthService } from '../services/auth-service'
import type { HealthService } from '../services/health-service'
import type { StatsService } from '../services/stats-service'
import type { SuggestionService } from '../services/suggestion-service'
import type { TicketService } from '../services/ticket-service'

type AppServices = {
  authService: AuthService
  ticketService: TicketService
  attachmentService: AttachmentService
  suggestionService: SuggestionService
  statsService: StatsService
  healthService: HealthService
}

export function createApp(services: AppServices, options: { corsOrigin: string; jwtSecret: string }) {
  const app = express()
  const auth = createAuth(options.jwtSecret)

  app.use(cors({ origin: options.corsOrigin }))
  app.use(express.json())

  app.use('/api/health', createHealthRouter(services.healthService))
  app.use('/api/auth', createAuthRouter(services.authService, auth))
  app.use('/api/tickets', createTicketRouter(services, auth))
  app.use('/api/attachments', createAttachmentRouter(services.attachmentService, auth))
  app.use('/api/stats', createStatsRouter(services.statsService, auth))

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}
