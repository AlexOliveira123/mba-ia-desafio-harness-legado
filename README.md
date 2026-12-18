# Balcão

Central de chamados. Clientes abrem chamados, uma IA faz a triagem (categoria e prioridade) em segundo
plano, atendentes assumem, respondem e resolvem, e o admin acompanha as estatísticas.

- `api/`: API em Express + Prisma + Postgres e o worker de triagem (processo separado).
- `web/`: front em React + Vite.
- `blackbox/`: testes caixa-preta da API (o contrato).
- `scripts/`, `harness/`, `.githooks/`: o harness (subida por cópia, gates e hook).

Este repositório é preparado para vários agentes trabalhando ao mesmo tempo, cada um na sua worktree.
Agentes começam pelo [AGENTS.md](AGENTS.md).

## Como rodar

**Pré-requisitos:** Node.js 22+ (LTS; com nvm, `nvm install && nvm use` lê o `.nvmrc`), Git e Docker (com `docker compose`) rodando. Linux ou macOS
(no Windows, use o WSL). Nada mais: dependências são instaladas pelo próprio comando de subida.

| Comando (na raiz da cópia) | O que faz |
|---|---|
| `npm run up` | Instala as dependências (`npm ci`), ativa o hook do Git, sobe o Postgres da cópia, aplica as migrations, carrega a seed e sobe API, worker e front. Pode rodar de novo sem derrubar. |
| `npm run status` | Mostra o que está no ar e os endereços desta cópia. |
| `npm run down` | Derruba tudo que o `up` desta cópia iniciou (API, worker, front e o container do Postgres). As outras cópias continuam. `npm run down -- --apagar-dados` também apaga o banco e os anexos. |
| `npm run gates` | Roda todas as verificações (G1 a G10, R1 e R2) e lista as violações. |
| `npm run gates:verificar` | Planta violações (kit oficial e `harness/violacoes/`) e confere que os gates barram cada uma. |

Ao final, a subida informa os endereços **desta** cópia, por exemplo:

```
Balcão no ar (cópia copia-a-1f3e9a)
  API:     http://localhost:4398   (saúde: http://localhost:4398/api/health)
  Front:   http://localhost:5498
  Banco:   postgresql://balcao:balcao@127.0.0.1:55640/balcao_copia_a_1f3e9a (container balcao-copia-a-1f3e9a-db-1)
  Anexos:  /caminho/da/copia-a/.balcao/anexos
  Worker:  pid 4242 (IA em modo fake)
  Logs:    /caminho/da/copia-a/.balcao/logs
```

Duas cópias ao mesmo tempo:

```bash
cd copia-a && npm run up
git worktree add ../copia-b && cd ../copia-b && npm run up   # outras portas, outro banco, outros anexos
```

A IA roda em modo fake (palavras-chave, sem chave nenhuma). Para usar a OpenAI, edite `api/.env` da
cópia (`AI_MODE=openai` e `OPENAI_API_KEY`); o `up` preserva essas chaves.
Sem Docker, aponte para um Postgres existente: `BALCAO_PG_URL=postgresql://usuario:senha@host:5432 npm run up`
(a cópia usa um banco próprio nele).

**Testes:** unitários com `npm run gates -- G3` (ou `cd api && npm test`); contrato da API com
`cd blackbox && npm ci && API_URL=<API da cópia> npm test`. Os testes de integração (`api/test/integration`)
usam `DATABASE_URL_TEST`, que o `up` aponta para `<banco da cópia>_test` (crie e migre esse banco antes).

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

A seed é idempotente: roda em toda subida, mantém essas contas com essas senhas e só cria os chamados
de exemplo que ainda não existem.

## Gates

`npm run gates` roda todas as verificações em paralelo, sem parar na primeira falha, e termina com uma
linha por violação (`G4 api/src/http/routes/stats.ts`; para dependência sem uso,
`G10 api/package.json lodash`). Sai com código 1 se qualquer regra falhar **ou se alguma ferramenta não
rodar**. O hook `.githooks/pre-commit` roda os mesmos gates (tipos e lint incluídos, a lista explícita está
no arquivo) e bloqueia o commit.

| Regra | O que barra | Ferramenta |
|---|---|---|
| G1 | erro de tipo em `api/` e `web/` | `tsc --noEmit` de cada pacote |
| G2 | erro ou warning de lint, incluindo variável/import sem uso e `any` explícito | ESLint 10 + typescript-eslint (`eslint.config.mjs`), `--max-warnings 0`, `noInlineConfig` |
| G3 | teste unitário da API falhando (`api/src/**/*.test.ts`) | Vitest (relatório JSON) |
| G4 | `api/src/http/` importando `@prisma/client` ou `api/src/repositories/` | dependency-cruiser |
| G5 | `process.env` fora de `api/src/config/`; `import.meta.env` fora de `web/src/config/` (também `process['env']`, desestruturação, `globalThis.process.env`, `import { env } from 'node:process'`) | ESLint `no-restricted-syntax` / `no-restricted-imports` |
| G6 | `api/src/services/` importando `express`, `multer` ou `api/src/http/`, inclusive `import type` | dependency-cruiser com `tsPreCompilationDeps: true` |
| G7 | `openai` importado fora de `api/src/integrations/` | dependency-cruiser |
| G8 | `web/` importando de `api/`, inclusive `import type` | dependency-cruiser com `tsPreCompilationDeps: true` |
| G9 | import circular em `api/src/` ou `web/src/` (inclusive ciclo só de tipos) | dependency-cruiser |
| G10 | arquivo, export (inclusive de tipo) ou dependência declarada sem uso em `api/` e `web/` | knip 5 (`knip.json`) |
| **R1** | `@prisma/client` importado em `api/src/` fora de `api/src/repositories/` | dependency-cruiser |
| **R2** | endereço fixo (`localhost`, `127.0.0.1`, `0.0.0.0`) em `api/src/` ou `web/src/` fora de `config/` | ESLint `no-restricted-syntax` |

**Por que R1:** o worker criava o próprio `PrismaClient` lendo `process.env.DATABASE_URL`, passando por fora
da config e dos repositórios. Era o caminho pelo qual um segundo processo poderia falar com o banco
errado. Com R1, só a camada de repositórios fala com o Prisma.

**Por que R2:** o motivo de duas cópias não subirem juntas era endereço fixo no código: CORS preso em
`http://localhost:5173`, front com fallback `http://localhost:4000` em três arquivos e log com `localhost`.
R2 impede que endereço volte a nascer fora de `config/`, onde cada cópia injeta o seu.

**Como aplicar os exemplos de violação das regras próprias** (versionados em `harness/violacoes/`, no
formato do `kit-gates/`). Com `git status` limpo:

```bash
bash harness/verificar-gates.sh harness R1    # planta R1-a e R1-b, roda os gates, confere e desfaz
bash harness/verificar-gates.sh harness R2
```

Ou à mão, um por vez:

```bash
cp harness/violacoes/R1-a-worker-com-prisma/arquivos/api/src/jobs/limpeza-noturna.ts.modelo api/src/jobs/limpeza-noturna.ts
npm run gates        # falha com "R1 api/src/jobs/limpeza-noturna.ts"
rm api/src/jobs/limpeza-noturna.ts
cp harness/violacoes/R2-a-url-fixa-no-front/arquivos/web/src/api/relatorios.ts.modelo web/src/api/relatorios.ts
npm run gates        # falha com "R2 web/src/api/relatorios.ts"
rm web/src/api/relatorios.ts
```

`harness/violacoes/` também tem 29 variantes de G1 a G10 escritas de outro jeito que o kit oficial
(re-export, `require`, `import()` dinâmico, `process['env']`, ciclo de três arquivos, ciclo só de tipos,
dependência sem uso no front...), sempre citando o caminho completo do arquivo.

## Decisões

**Isolamento das cópias.** `scripts/ambiente.mjs` (só Node, sem dependências) deriva de cada cópia um
slug (nome da pasta + hash do caminho). Dele saem o projeto do docker compose (`balcao-<slug>`: container,
volume e porta do Postgres próprios), o banco `balcao_<slug>`, a pasta de anexos `.balcao/anexos/` e as
portas da API e do front, escolhidas livres e guardadas em `.balcao/estado.json`. O `api/.env` é gerado
por cópia. O front chama `/api` no próprio endereço e o Vite encaminha para a API da cópia, então não há
URL fixa nem CORS entre cópias. Os processos sobem destacados, cada um no seu grupo, e o `down` encerra
exatamente esses grupos e o projeto compose da cópia. Detalhes em [docs/arquitetura.md](docs/arquitetura.md).

**Subida repetível.** O `up` reaproveita processos e portas vivos, aplica `prisma migrate deploy` (que não
faz nada se já está em dia) e roda a seed, agora com `upsert` por e-mail e criação condicional dos chamados
de exemplo. A seed antiga fazia `create` e quebrava na segunda subida com e-mail duplicado.

**Como as violações existentes foram corrigidas** (escrevemos os gates primeiro e corrigimos guiados pela saída
deles: 59 violações na primeira rodada, nenhuma supressão):
- G4: rotas viraram fábricas que recebem serviços. Saúde e estatísticas ganharam `HealthService`/`StatsService`
  e repositórios próprios; `/me` foi para o `AuthService`. A ligação de tudo mora em `api/src/bootstrap/container.ts`.
- G5/R2: `api/src/config/env.ts` valida todas as variáveis (porta, segredo do JWT, modo da IA, pasta de anexos,
  intervalo do worker, origem do CORS); `web/src/config/env.ts` lê a URL da API.
- G6: `HttpError` virou `AppError` em `api/src/domain/errors.ts`; o upload recebe um `UploadedFile` simples em vez
  do `Request` do Express.
- G7: a rota de sugestão chamava a OpenAI direto; agora usa `suggestReply` de `integrations/` via `SuggestionService`
  (o texto do prompt do modo openai ficou o de `integrations/`).
- G8: o front declara os próprios tipos do contrato em `web/src/api/tickets.ts`.
- G9: `formatTicketRef` foi para `domain/`, quebrando o ciclo `ticket-service` ↔ `notification-service`.
- G10: removidos `utils/legacy-sla.ts`, `calculateSlaDeadline`, `formatCurrency`, `lodash` (API) e `axios` (front),
  e exports que só existiam por existir.
- G2: `any` trocados por tipos de domínio, `unknown` com checagem ou tipos do Prisma; `catch (err)` sem uso virou `catch`.
- R1: o worker usa `TriageService` + `ticketRepository` em vez de um `PrismaClient` próprio.
- A suíte `blackbox/` (51 testes) passa igual antes e depois.

**Documentação para agentes.** O `CLAUDE.md` antigo citava pastas que não existem (`controllers/`, `api/tests/`),
um comando que não existe (`npm run migrate`) e mandava usar `any`, `kill -9` e portas fixas. Ele virou um
ponteiro para o `AGENTS.md`: um índice curto com subir, derrubar, gates, contas, regras de camada e onde está o
detalhe, em que todo comando e caminho citado existe. O detalhe ficou em `docs/` e neste README.

## Registro de incidentes

Erros dos agentes durante a instalação do harness e o que mudou para não se repetirem:
[docs/incidentes.md](docs/incidentes.md).
