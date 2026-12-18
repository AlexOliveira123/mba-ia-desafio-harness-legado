# Registro de incidentes

Erros reais de agentes (Claude, nesta instalação do harness) e a mudança no harness que impede a
repetição. Cada entrada aponta o commit da mudança (`git show --stat <hash>`).

## 1. Gate de tipos citava um arquivo que não existe (`api/api/src/...`)

- **O que aconteceu:** o agente escreveu `scripts/gates.mjs` juntando a pasta do pacote ao caminho que o
  `tsc` imprime. O `tsc` já imprime relativo à raiz, então a lista final saía `G1 api/api/src/services/x.ts`.
  O `kit-gates/` deu 19/19 "barrada" assim mesmo, porque o campo `cita` dele traz só o nome do arquivo.
  O erro só apareceu no teste manual do hook.
- **Mudança no harness:** caminho corrigido e `harness/violacoes/` passou a citar o **caminho completo**
  (`cita=web/src/components/Contador.tsx`). `npm run gates:verificar` roda o kit oficial e essas
  violações; uma linha com o arquivo errado agora sai "sem o arquivo".
- **Commit:** `6c62a1a`

## 2. Opção do dependency-cruiser desligou G6, G7 e R1 sem aviso

- **O que aconteceu:** na primeira versão de `.dependency-cruiser.cjs` o agente colocou
  `exclude: node_modules` (parecia só performance). Isso apaga do grafo toda dependência de pacote npm:
  `import OpenAI from 'openai'` em rota, `import type { Request } from 'express'` em serviço e o
  `PrismaClient` do worker sumiram, e os gates passavam. Foi pego ao listar as dependências resolvidas.
- **Mudança no harness:** `exclude` só de `dist/` (com `doNotFollow` para `node_modules`), comentário no
  arquivo explicando o porquê, e variantes de G6/G7/R1 versionadas em `harness/violacoes/` (`X06-*`,
  `X07-*`, `R1-*`) para que a próxima mudança de config que desligue a regra falhe em `npm run gates:verificar`.
- **Commit:** `d78c866`

## 3. Ferramenta de código morto quebrou e poderia ter passado em silêncio

- **O que aconteceu:** o agente instalou o `knip` mais recente (v6). No ambiente de execução ele morreu
  com `RangeError: Array buffer allocation failed` (parser nativo) sem gerar o relatório. Um orquestrador
  que só procura violações na saída teria lido "nenhuma violação" e liberado G10.
- **Mudança no harness:** `knip` fixado na v5 (parser TypeScript, roda em qualquer máquina) e
  `scripts/gates.mjs` trata ferramenta que não roda ou não entrega relatório como falha
  ("NÃO RODOU" + linha `G10 knip (a ferramenta não rodou)`, código 1).
- **Commit:** `99d5ed7`

## 4. `npm uninstall` reescreveu centenas de linhas do lockfile

- **O que aconteceu:** para tirar o `lodash` sem uso (G10), o agente rodou `npm uninstall lodash` em
  `api/`. A versão local do npm acrescentou `"peer": true` em dezenas de pacotes do
  `api/package-lock.json`: um diff enorme e sem relação com a mudança. O agente desfez e removeu só
  as duas entradas do `lodash` do lockfile, conferindo com `npm ci`.
- **Mudança no harness:** `npm run up` instala sempre com `npm ci` (respeita o lockfile) e o `AGENTS.md`
  diz para não usar `npm install` para instalar.
- **Commit:** `1702caa`

## 5. CLAUDE.md legado mandava o agente fazer o contrário das regras

- **O que aconteceu:** ao abrir a sessão, o agente recebeu o `CLAUDE.md` antigo: "use `any` para não
  travar a entrega", "`kill -9` na porta", "nunca mude as portas 4000/5173/5432", testes em
  `api/tests/`, `npm run migrate` (não existe) e `api/src/controllers/` (não existe). Seguir isso quebraria
  G2, o isolamento entre cópias e o próprio fluxo de subida.
- **Mudança no harness:** o `CLAUDE.md` virou um ponteiro para o `AGENTS.md`, que só cita comandos e
  caminhos que existem (`npm run up|down|status|gates`), e os gates barram o que o texto antigo pedia
  (`any`, porta fixa, supressão).
- **Commit:** `1702caa`

## 6. Dependências de outra plataforma reaproveitadas na subida

- **O que aconteceu:** o agente trabalhou numa VM Linux (arm64) montando a pasta do repositório do Mac e
  rodou `npm ci` lá. O `node_modules` ficou com binários nativos de Linux (engines do Prisma, esbuild,
  rolldown do Vite). O `up` só reinstalava quando o lockfile mudava, então no Mac ele reaproveitaria
  esses binários e a API, o front ou o `prisma generate` quebrariam.
- **Mudança no harness:** `scripts/ambiente.mjs` grava `node_modules/.balcao-plataforma`
  (sistema, arquitetura e versão maior do Node) e reinstala com `npm ci` quando não bate, gerando de novo o
  Prisma Client.
- **Commit:** `b3069b3`
