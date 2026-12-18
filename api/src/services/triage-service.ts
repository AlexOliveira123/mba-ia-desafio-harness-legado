import { TicketCategory, TicketPriority } from '../domain/ticket'
import { TicketRepository } from '../repositories/ticket-repository'

type Classifier = (ticket: {
  title: string
  description: string
}) => Promise<{ category: TicketCategory; priority: TicketPriority }>

const BATCH = 10

export class TriageService {
  constructor(
    private tickets: Pick<TicketRepository, 'listPendingTriage' | 'update'>,
    private classify: Classifier,
  ) {}

  async runOnce() {
    const pending = await this.tickets.listPendingTriage(BATCH)
    for (const ticket of pending) {
      try {
        const result = await this.classify(ticket)
        await this.tickets.update(ticket.id, { category: result.category, priority: result.priority, triageStatus: 'done' })
        console.log(`chamado ${ticket.id} triado: ${result.category}/${result.priority}`)
      } catch (err) {
        console.log(`falha na triagem do chamado ${ticket.id}: ${err instanceof Error ? err.message : String(err)}`)
        await this.tickets.update(ticket.id, { triageStatus: 'failed' })
      }
    }
  }
}
