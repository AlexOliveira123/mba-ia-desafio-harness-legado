import os from 'os'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { AttachmentService, UploadedFile } from './attachment-service'
import { AppError } from '../domain/errors'
import { Attachment, CurrentUser, Ticket } from '../domain/ticket'
import { AttachmentRepository, NewAttachment } from '../repositories/attachment-repository'

const ticket = { id: 't1', customerId: 'c1' } as Ticket

const fakeTickets = {
  getById: async (user: CurrentUser, id: string) => {
    if (id !== ticket.id || (user.role === 'customer' && user.id !== ticket.customerId)) {
      throw new AppError(404, 'not_found', 'Chamado não encontrado')
    }
    return ticket
  },
}

const fakeAttachments: AttachmentRepository = {
  create: async (data: NewAttachment): Promise<Attachment> => ({ id: 'att1', createdAt: new Date(), ...data }),
  findById: async () => null,
}

function file(overrides: Partial<UploadedFile>): UploadedFile {
  return { size: 10, mimetype: 'text/plain', originalname: 'a.txt', buffer: Buffer.from(''), ...overrides }
}

const customer: CurrentUser = { id: 'c1', role: 'customer' }
const uploadDir = path.join(os.tmpdir(), 'balcao-unit-uploads')

describe('AttachmentService', () => {
  const service = new AttachmentService(fakeAttachments, fakeTickets, uploadDir)

  it('exige arquivo', async () => {
    await expect(service.upload(customer, 't1', undefined)).rejects.toMatchObject({ status: 422 })
  })

  it('recusa arquivo maior que 5 MB', async () => {
    await expect(service.upload(customer, 't1', file({ size: 5 * 1024 * 1024 + 1 }))).rejects.toMatchObject({
      status: 413,
      code: 'file_too_large',
    })
  })

  it('recusa tipo não suportado', async () => {
    await expect(service.upload(customer, 't1', file({ mimetype: 'image/gif', originalname: 'a.gif' }))).rejects.toMatchObject({
      status: 415,
      code: 'unsupported_type',
    })
  })

  it('não deixa outro cliente enviar', async () => {
    await expect(service.upload({ id: 'c2', role: 'customer' }, 't1', undefined)).rejects.toMatchObject({ status: 404 })
  })

  it('grava o arquivo na pasta de anexos configurada', async () => {
    const created = await service.upload(customer, 't1', file({ buffer: Buffer.from('oi') }))
    expect(created.storedName.endsWith('.txt')).toBe(true)
    const { filePath } = await new AttachmentService(
      { ...fakeAttachments, findById: async () => created },
      fakeTickets,
      uploadDir,
    ).getForDownload(customer, created.id)
    expect(filePath).toBe(path.join(uploadDir, created.storedName))
  })
})
