import { z } from 'zod'

// Único lugar da API que lê process.env (G5). O resto do código recebe valores já validados.
const schema = z.object({
  DATABASE_URL: z.string().default(''),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  JWT_SECRET: z.string().min(1).default('dev-secret'),
  AI_MODE: z.string().default('fake'),
  OPENAI_API_KEY: z.string().optional(),
  UPLOAD_DIR: z.string().min(1).default('/tmp/balcao/uploads'),
  TRIAGE_INTERVAL_MS: z.coerce.number().positive().default(2000),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
})

export const env = schema.parse(process.env)

export function requireDatabaseUrl(): string {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL não definida: suba o ambiente com npm run up (ele gera api/.env)')
  }
  return env.DATABASE_URL
}
