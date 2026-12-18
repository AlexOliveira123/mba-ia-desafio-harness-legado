# AGENTS.md: porta de entrada dos agentes no Balcão

Central de chamados: API Express + Prisma + Postgres (`api/`), worker de triagem
(`api/src/jobs/triage-worker.ts`, processo separado) e front React + Vite (`web/`).
Cada cópia (clone ou worktree) roda isolada: portas, banco, anexos e worker próprios.

## Ambiente (rode da raiz da cópia)
- `npm run up`: instala, sobe Postgres, migra, carrega a seed e sobe API, worker e front.
  Pode rodar de novo sem derrubar. Imprime API, front, banco e pasta de anexos da cópia.
- `npm run status`: o que está no ar e os endereços desta cópia.
- `npm run down`: derruba só esta cópia (`npm run down -- --apagar-dados` zera banco e anexos).
- Nunca use portas fixas, `kill -9` ou `docker compose` à mão: é tudo por cópia.
- Logs em `.balcao/logs/`; config da API em `api/.env` (gerado pelo `up`, não versionado).
- Sem Docker: `BALCAO_PG_URL=postgresql://usuario:senha@host:porta npm run up`.

## Contas da seed
- admin: `admin@balcao.dev` / `Admin@123`
- atendente: `agente@balcao.dev` / `Agente@123`
- cliente: `cliente@balcao.dev` / `Cliente@123`

## Antes de dizer que terminou
1. `npm run gates`: tem que terminar com `Gates OK`. Saída: uma linha `ID arquivo` por violação.
   Só algumas regras: `npm run gates -- G4 G6`.
2. Contrato da API: `cd blackbox && npm ci && API_URL=<API> npm test`, com `<API>` igual
   à linha `API:` de `npm run up` ou `npm run status` (ex.: `http://localhost:4398`).
3. O hook `.githooks/pre-commit` roda os gates em todo commit. Não use `--no-verify`.
- Mudou um gate? `npm run gates:verificar` (planta violações e confere que elas são barradas).

## Regras de camada (os gates barram; supressão não vale)
- `api/src/http/`: só Express; fala com `api/src/services/`. Nada de Prisma nem `api/src/repositories/` (G4).
- `api/src/services/`: regra de negócio; sem `express`, `multer` ou `api/src/http/`, nem `import type` (G6).
  Erros de negócio: `AppError` de `api/src/domain/errors.ts`.
- `api/src/repositories/`: único lugar com `@prisma/client` (R1).
- `api/src/integrations/`: único lugar com `openai` (G7).
- `api/src/bootstrap/container.ts`: liga repositórios, integrações e serviços (composition root).
- Variáveis de ambiente: só em `api/src/config/env.ts` e `web/src/config/env.ts` (G5).
- Endereço fixo (`localhost`, `127.0.0.1`) só em `api/src/config/` e `web/src/config/` (R2).
- `web/` não importa nada de `api/`, nem tipo (G8). Tipos do contrato ficam em `web/src/api/`.
- Sem ciclos (G9), sem `any` explícito e sem import/variável sem uso (G2),
  sem arquivo, export ou dependência sem uso (G10). Testes unitários: `api/src/**/*.test.ts` (G3).

## Dependências
- Instale com `npm ci` (o `up` já faz). `npm install` reescreve metadados do lockfile.
- Dependência nova só se for usada (G10 acusa a sobra).

## Onde está o detalhe
- `README.md`: como rodar, gates e ferramentas, decisões.
- `docs/arquitetura.md`: camadas, fluxo de uma requisição e como cada cópia é isolada.
- `docs/incidentes.md`: erros de agentes e a mudança no harness que impede a repetição.
- `scripts/gates.mjs`, `eslint.config.mjs`, `.dependency-cruiser.cjs`, `knip.json`: os gates.
- `harness/violacoes/`: exemplos de violação (R1, R2 e variantes de G1-G10).
