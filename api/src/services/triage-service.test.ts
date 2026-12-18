import { describe, expect, it } from 'vitest'
import { TriageService } from './triage-service'
import { Ticket } from '../domain/ticket'
import { TicketUpdate } from '../repositories/ticket-repository'

function pendingTicket(id: string, title: string): Ticket {
  const now = new Date()
  return {
    id,
    title,
    description: 'Descrição do chamado de teste',
    status: 'open',
    category: null,
    priority: null,
    triageStatus: 'pending',
    customerId: 'c1',
    assigneeId: null,
    createdAt: now,
    updatedAt: now,
  }
}

describe('TriageService', () => {
  it('grava a classificação e marca falha quando o classificador lança', async () => {
    const tickets = [pendingTicket('t1', 'Fatura em dobro'), pendingTicket('t2', 'Teste [falha-ia]')]
    const updates: Array<[string, TicketUpdate]> = []
    const service = new TriageService(
      {
        listPendingTriage: async () => tickets,
        update: async (id, data) => {
          updates.push([id, data])
          return { ...tickets.find((t) => t.id === id)!, ...data }
        },
      },
      async (t) => {
        if (t.title.includes('[falha-ia]')) throw new Error('classificacao falhou')
        return { category: 'billing', priority: 'urgent' }
      },
    )

    await service.runOnce()

    expect(updates).toEqual([
      ['t1', { category: 'billing', priority: 'urgent', triageStatus: 'done' }],
      ['t2', { triageStatus: 'failed' }],
    ])
  })
})
