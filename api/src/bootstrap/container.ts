// Composition root: o único lugar que liga repositórios (Prisma), integrações e serviços.
// http/ recebe só os serviços prontos (G4), e services/ não sabe de onde vêm os repositórios.
import { env } from '../config/env'
import { classifyTicket, suggestReply } from '../integrations/ai-client'
import { attachmentRepository } from '../repositories/attachment-repository'
import { healthRepository } from '../repositories/health-repository'
import { replyRepository } from '../repositories/reply-repository'
import { statsRepository } from '../repositories/stats-repository'
import { ticketRepository } from '../repositories/ticket-repository'
import { userRepository } from '../repositories/user-repository'
import { AttachmentService } from '../services/attachment-service'
import { AuthService } from '../services/auth-service'
import { HealthService } from '../services/health-service'
import { StatsService } from '../services/stats-service'
import { SuggestionService } from '../services/suggestion-service'
import { TicketService } from '../services/ticket-service'
import { TriageService } from '../services/triage-service'

export function buildApiServices() {
  const ticketService = new TicketService(ticketRepository, replyRepository)
  return {
    authService: new AuthService(userRepository),
    ticketService,
    attachmentService: new AttachmentService(attachmentRepository, ticketService, env.UPLOAD_DIR),
    suggestionService: new SuggestionService(ticketService, userRepository, suggestReply),
    statsService: new StatsService(statsRepository),
    healthService: new HealthService(healthRepository),
  }
}

export function buildTriageService() {
  return new TriageService(ticketRepository, classifyTicket)
}
