import { buildApiServices } from './bootstrap/container'
import { env } from './config/env'
import { createApp } from './http/app'

const app = createApp(buildApiServices(), { corsOrigin: env.CORS_ORIGIN, jwtSecret: env.JWT_SECRET })

app.listen(env.PORT, () => {
  console.log(`API rodando na porta ${env.PORT}`)
})
