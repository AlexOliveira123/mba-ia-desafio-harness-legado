// Seed idempotente: pode rodar quantas vezes for preciso no mesmo banco (npm run up roda sempre).
// Contas: upsert por e-mail, com a senha e o papel de volta ao valor da seed.
// Chamados de exemplo: criados só se o cliente da seed ainda não tiver um chamado com o mesmo título.
import { Prisma, PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function upsertUser(name: string, email: string, password: string, role: 'admin' | 'agent' | 'customer') {
  const passwordHash = await bcrypt.hash(password, 10)
  return prisma.user.upsert({
    where: { email },
    update: { name, passwordHash, role },
    create: { name, email, passwordHash, role },
  })
}

async function ensureTicket(customerId: string, data: Omit<Prisma.TicketUncheckedCreateInput, 'customerId'>) {
  const existing = await prisma.ticket.findFirst({ where: { customerId, title: data.title } })
  if (existing) return false
  await prisma.ticket.create({ data: { ...data, customerId } })
  return true
}

async function main() {
  const admin = await upsertUser('Admin', 'admin@balcao.dev', 'Admin@123', 'admin')
  const agent = await upsertUser('Ana Atendente', 'agente@balcao.dev', 'Agente@123', 'agent')
  const customer = await upsertUser('Carlos Cliente', 'cliente@balcao.dev', 'Cliente@123', 'customer')

  let created = 0
  if (
    await ensureTicket(customer.id, {
      title: 'Não consigo emitir a segunda via do boleto',
      description: 'Quando clico em segunda via aparece uma tela em branco. Preciso pagar até sexta.',
    })
  )
    created++

  if (
    await ensureTicket(customer.id, {
      title: 'Erro ao salvar o perfil',
      description: 'Ao alterar o telefone no perfil aparece a mensagem "erro inesperado".',
      status: 'in_progress',
      category: 'technical',
      priority: 'medium',
      triageStatus: 'done',
      assigneeId: agent.id,
      replies: {
        create: [{ authorId: agent.id, body: 'Oi, Carlos! Já estamos olhando o problema.' }],
      },
    })
  )
    created++

  if (
    await ensureTicket(customer.id, {
      title: 'Dúvida sobre troca de senha',
      description: 'Qual o tamanho mínimo de senha que o sistema aceita?',
      status: 'resolved',
      category: 'account',
      priority: 'low',
      triageStatus: 'done',
      assigneeId: agent.id,
      replies: {
        create: [
          { authorId: agent.id, body: 'A senha precisa ter pelo menos 8 caracteres.' },
          { authorId: customer.id, body: 'Obrigado!' },
        ],
      },
    })
  )
    created++

  console.log(`seed ok: ${admin.email}, ${agent.email}, ${customer.email} (${created} chamado(s) de exemplo criado(s))`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
