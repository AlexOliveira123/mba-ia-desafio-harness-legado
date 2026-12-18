import { AppError } from '../domain/errors'
import { CurrentUser, Ticket } from '../domain/ticket'
import { UserRepository } from '../repositories/user-repository'

type ReplySuggester = (input: { customerName: string; title: string; description: string }) => Promise<string>

type TicketAccess = { getById(user: CurrentUser, id: string): Promise<Ticket> }

export class SuggestionService {
  constructor(
    private tickets: TicketAccess,
    private users: Pick<UserRepository, 'findById'>,
    private suggest: ReplySuggester,
  ) {}

  async suggestReply(user: CurrentUser, ticketId: string) {
    if (user.role === 'customer') {
      throw new AppError(403, 'forbidden', 'Só atendentes e admins podem pedir sugestão')
    }
    const ticket = await this.tickets.getById(user, ticketId)
    const customer = await this.users.findById(ticket.customerId)
    const customerName = customer ? customer.name : 'cliente'
    return this.suggest({ customerName, title: ticket.title, description: ticket.description })
  }
}
