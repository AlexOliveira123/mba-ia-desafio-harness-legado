# Arquitetura do Balcão

## Camadas da API (`api/src/`)

```
main.ts ──> bootstrap/container.ts ──> repositories/ (Prisma)   integrations/ (IA fake/OpenAI)
   │                 │                        ▲                          ▲
   │                 └──────> services/ ──────┴──────────(injeção)───────┘
   └──> http/app.ts ──> http/routes/* ──> services/
jobs/triage-worker.ts ──> bootstrap/container.ts ──> services/triage-service.ts
config/env.ts: única leitura de process.env      domain/: tipos, AppError e funções puras
```

| Pasta | Pode importar | Não pode importar | Gate |
|---|---|---|---|
| `http/` | `express`, `multer`, `services/` (tipos), `domain/` | `@prisma/client`, `repositories/` | G4 |
| `services/` | `domain/`, `repositories/` (interfaces) | `express`, `multer`, `http/` (nem `import type`) | G6 |
| `repositories/` | `@prisma/client`, `domain/`, `config/` | n/a | R1 (é o único com Prisma) |
| `integrations/` | `openai`, `config/`, `domain/` | n/a | G7 (é o único com `openai`) |
| `bootstrap/` | tudo acima | `http/` | composition root |

- Rotas são fábricas (`createTicketRouter(services, auth)`): recebem serviços prontos, não instanciam nada.
- Serviços recebem as dependências no construtor (repositório, classificador, sugeridor, pasta de anexos),
  então os testes unitários usam fakes em memória e não precisam de banco.
- Erros de negócio são `AppError(status, code, message)` (`domain/errors.ts`); o `errorHandler` de `http/`
  traduz para `{ "error": code, "message": message }`, o mesmo formato de antes.

## Front (`web/src/`)

- `config/env.ts` é o único lugar que lê `import.meta.env` (G5).
- O front chama `/api/...` no próprio endereço; o Vite (`web/vite.config.ts`) encaminha para a API da
  cópia (`BALCAO_API_PORT`). Nenhuma URL fixa no código (R2) e nenhum problema de CORS entre cópias.
- Os tipos do contrato HTTP ficam em `web/src/api/` (G8: nada de `api/`).

## Isolamento por cópia (`scripts/ambiente.mjs`)

Cada cópia tem um slug: nome da pasta + 6 caracteres do hash do caminho absoluto.

| Recurso | Como fica isolado |
|---|---|
| Postgres | um projeto docker compose por cópia (`balcao-<slug>`): container, volume e porta próprios |
| Banco | `balcao_<slug>` (também com `BALCAO_PG_URL`, num Postgres compartilhado) |
| Portas | API a partir de 4100, front a partir de 5200, Postgres a partir de 55432, com deslocamento pelo slug; livres de verdade (bind e connect em 127.0.0.1 e ::1) e guardadas em `.balcao/estado.json` |
| Anexos | `.balcao/anexos/` da cópia (`UPLOAD_DIR`) |
| Worker | processo próprio lendo o banco da cópia |
| Config | `api/.env` gerado pelo `up`; chaves do desenvolvedor (`AI_MODE`, `OPENAI_API_KEY`) são mantidas |

`up` é idempotente: reaproveita portas e processos vivos, `prisma migrate deploy` e seed por upsert.
`down` encerra os grupos de processos que o `up` da cópia iniciou e faz `docker compose down` do
projeto da cópia (o volume fica, a não ser com `--apagar-dados`).
