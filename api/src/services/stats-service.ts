import { CountRow, StatsRepository } from '../repositories/stats-repository'

function tally(rows: CountRow[], initial: Record<string, number>) {
  const result = { ...initial }
  for (const row of rows) {
    result[row.key || 'untriaged'] = row.count
  }
  return result
}

export class StatsService {
  constructor(private stats: StatsRepository) {}

  async summary() {
    const [statusRows, categoryRows, priorityRows] = await Promise.all([
      this.stats.countByStatus(),
      this.stats.countByCategory(),
      this.stats.countByPriority(),
    ])
    return {
      byStatus: tally(statusRows, { open: 0, in_progress: 0, resolved: 0 }),
      byCategory: tally(categoryRows, { billing: 0, technical: 0, account: 0, other: 0, untriaged: 0 }),
      byPriority: tally(priorityRows, { low: 0, medium: 0, high: 0, urgent: 0, untriaged: 0 }),
    }
  }
}
