#!/usr/bin/env node
// Ambiente do Balcão por cópia (clone ou worktree). Só usa Node, Git e Docker.
//
//   npm run up      sobe Postgres, migrations, seed, API, worker e front DESTA cópia
//   npm run down    derruba tudo que o up desta cópia iniciou (as outras cópias continuam)
//   npm run status  mostra o que está no ar
//
// Isolamento: cada cópia tem um "slug" (nome da pasta + hash do caminho). Dele saem o projeto
// do docker compose (container e volume próprios), o nome do banco e as portas, que são
// escolhidas livres e guardadas em .balcao/estado.json para a próxima subida reaproveitar.
// Tudo que é da cópia fica em .balcao/ (ignorado pelo Git): estado, logs e anexos.
//
// Sem Docker? Exporte BALCAO_PG_URL=postgresql://usuario:senha@host:porta e o up usa esse
// Postgres, com um banco próprio para a cópia, sem subir container.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const STATE_DIR = path.join(ROOT, '.balcao')
const STATE_FILE = path.join(STATE_DIR, 'estado.json')
const LOG_DIR = path.join(STATE_DIR, 'logs')
const UPLOAD_DIR = path.join(STATE_DIR, 'anexos')
const API_ENV = path.join(ROOT, 'api', '.env')

const base = path.basename(ROOT).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20) || 'balcao'
const SLUG = `${base}-${createHash('sha1').update(ROOT).digest('hex').slice(0, 6)}`
const PROJECT = `balcao-${SLUG}`
const DB_NAME = `balcao_${SLUG.replace(/-/g, '_')}`
const EXTERNAL_PG = process.env.BALCAO_PG_URL || ''
const SERVICES = ['api', 'worker', 'web']

const log = (msg) => console.log(`[balcao] ${msg}`)
const fail = (msg) => {
  console.error(`[balcao] ERRO: ${msg}`)
  process.exit(1)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  } catch {
    return { ports: {}, pids: {} }
  }
}

function writeState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n')
}

function sh(cmd, args, { cwd = ROOT, env = {}, quiet = false, allowFail = false } = {}) {
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: quiet ? 'pipe' : 'inherit', encoding: 'utf8' })
  if (r.error) {
    if (allowFail) return r
    fail(`não foi possível rodar ${cmd}: ${r.error.message}`)
  }
  if (r.status !== 0 && !allowFail) {
    if (quiet) process.stderr.write(`${r.stdout || ''}${r.stderr || ''}`)
    fail(`${cmd} ${args.join(' ')} falhou (código ${r.status})`)
  }
  return r
}

function alive(pid) {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}

function canBind(port) {
  return new Promise((resolve) => {
    const srv = net.createServer()
    srv.once('error', () => resolve(false))
    srv.listen({ port, exclusive: true }, () => srv.close(() => resolve(true)))
  })
}

function answers(host, port) {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port })
    sock.setTimeout(300)
    sock.once('connect', () => {
      sock.destroy()
      resolve(true)
    })
    sock.once('timeout', () => {
      sock.destroy()
      resolve(false)
    })
    sock.once('error', () => resolve(false))
  })
}

// Livre = dá para ouvir em todas as interfaces E ninguém atende em 127.0.0.1 nem em ::1
// (no macOS o bind no curinga pode passar mesmo com outro processo ouvindo só em localhost).
async function portFree(port) {
  if (!(await canBind(port))) return false
  return !(await answers('127.0.0.1', port)) && !(await answers('::1', port))
}

async function pickPort(preferred, start, taken) {
  if (preferred && !taken.has(preferred) && (await portFree(preferred))) return preferred
  // Começa num deslocamento derivado do slug para cópias diferentes não disputarem a mesma porta.
  const offset = parseInt(createHash('sha1').update(SLUG).digest('hex').slice(0, 4), 16) % 400
  for (let i = 0; i < 2000; i++) {
    const port = start + ((offset + i) % 2000)
    if (!taken.has(port) && (await portFree(port))) return port
  }
  fail(`nenhuma porta livre a partir de ${start}`)
}

// ---------------------------------------------------------------- dependências
// node_modules tem binários nativos (engines do Prisma, esbuild, rolldown). Se a pasta foi instalada
// em outra plataforma (ex.: uma VM Linux montando a pasta do Mac), reinstala (docs/incidentes.md #6).
const PLATFORM = `${process.platform}-${process.arch}-node${process.versions.node.split('.')[0]}`
const PLATFORM_MARKER = '.balcao-plataforma'

function needsInstall(dir) {
  const lock = path.join(dir, 'package-lock.json')
  const marker = path.join(dir, 'node_modules', '.package-lock.json')
  if (!fs.existsSync(marker)) return true
  const platform = path.join(dir, 'node_modules', PLATFORM_MARKER)
  if (!fs.existsSync(platform) || fs.readFileSync(platform, 'utf8').trim() !== PLATFORM) return true
  return fs.statSync(lock).mtimeMs > fs.statSync(marker).mtimeMs
}

function installDeps() {
  let reinstalledApi = false
  for (const dir of ['.', 'api', 'web']) {
    const abs = path.join(ROOT, dir)
    if (needsInstall(abs)) {
      log(`instalando dependências em ${dir === '.' ? 'raiz' : dir}/ (npm ci, respeita o lockfile; ${PLATFORM})`)
      sh('npm', ['ci', '--no-audit', '--no-fund'], { cwd: abs })
      fs.writeFileSync(path.join(abs, 'node_modules', PLATFORM_MARKER), PLATFORM + '\n')
      if (dir === 'api') reinstalledApi = true
    }
  }
  if (reinstalledApi || !fs.existsSync(path.join(ROOT, 'api', 'node_modules', '.prisma', 'client', 'index.d.ts'))) {
    log('gerando o Prisma Client')
    sh('npx', ['prisma', 'generate'], { cwd: path.join(ROOT, 'api') })
  }
}

function installHook() {
  sh('git', ['config', 'core.hooksPath', '.githooks'], { quiet: true, allowFail: true })
}

// ---------------------------------------------------------------- banco
function compose(args, env = {}, opts = {}) {
  return sh('docker', ['compose', '-p', PROJECT, '-f', path.join(ROOT, 'docker-compose.yml'), ...args], { env, ...opts })
}

function dbContainerRunning() {
  const r = compose(['ps', '--status', 'running', '-q', 'db'], {}, { quiet: true, allowFail: true })
  return r.status === 0 && Boolean((r.stdout || '').trim())
}

function waitTcp(host, port, timeoutMs) {
  const start = Date.now()
  return new Promise((resolve) => {
    const tryOnce = () => {
      const sock = net.connect({ host, port })
      sock.once('connect', () => {
        sock.destroy()
        resolve(true)
      })
      sock.once('error', () => {
        sock.destroy()
        if (Date.now() - start > timeoutMs) resolve(false)
        else setTimeout(tryOnce, 500)
      })
    }
    tryOnce()
  })
}

async function startDatabase(state, taken) {
  if (EXTERNAL_PG) {
    const url = new URL(EXTERNAL_PG)
    url.pathname = `/${DB_NAME}`
    log(`usando o Postgres de BALCAO_PG_URL (${url.host}), banco ${DB_NAME}`)
    if (!(await waitTcp(url.hostname, Number(url.port || 5432), 30000))) fail(`Postgres de BALCAO_PG_URL não responde em ${url.host}`)
    return { url: url.toString(), label: `${url.toString()} (Postgres externo de BALCAO_PG_URL)` }
  }
  if (sh('docker', ['info'], { quiet: true, allowFail: true }).status !== 0) {
    fail('Docker não está rodando. Abra o Docker e rode npm run up de novo.')
  }
  let port = state.ports.db
  if (!(port && dbContainerRunning())) {
    port = await pickPort(port, 55432, taken)
  }
  taken.add(port)
  state.ports.db = port
  writeState(state)
  log(`subindo o Postgres da cópia (projeto ${PROJECT}, porta ${port})`)
  compose(['up', '-d', '--wait'], { BALCAO_DB_PORT: String(port) })
  if (!(await waitTcp('127.0.0.1', port, 60000))) fail(`Postgres não respondeu na porta ${port}`)
  const url = `postgresql://balcao:balcao@127.0.0.1:${port}/${DB_NAME}`
  return { url, label: `${url} (container ${PROJECT}-db-1)` }
}

// ---------------------------------------------------------------- .env da API
function writeApiEnv(values) {
  // Mantém o que é do desenvolvedor (AI_MODE, OPENAI_API_KEY, JWT_SECRET...) e reescreve o que é da cópia.
  const source = fs.existsSync(API_ENV) ? API_ENV : path.join(ROOT, 'api', '.env.example')
  const managed = new Set(Object.keys(values))
  const kept = fs
    .readFileSync(source, 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.trim().startsWith('#') && !managed.has(l.split('=')[0].trim()))
  const out = [
    '# Gerado por npm run up. As chaves depois do marcador são da cópia e são reescritas a cada subida.',
    ...kept,
    '# --- gerenciado por scripts/ambiente.mjs',
    ...Object.entries(values).map(([k, v]) => `${k}=${v}`),
  ]
  fs.writeFileSync(API_ENV, out.join('\n') + '\n')
}

// ---------------------------------------------------------------- processos
function startProcess(name, cmd, args, cwd, env) {
  fs.mkdirSync(LOG_DIR, { recursive: true })
  const file = path.join(LOG_DIR, `${name}.log`)
  const fd = fs.openSync(file, 'a')
  fs.writeSync(fd, `\n===== ${new Date().toISOString()} iniciando ${name}\n`)
  const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ['ignore', fd, fd] })
  child.unref()
  fs.closeSync(fd)
  return child.pid
}

async function waitHttp(url, timeoutMs) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url)
      if (res.ok) return true
    } catch {
      // ainda subindo
    }
    await sleep(500)
  }
  return false
}

function tail(name, n = 30) {
  try {
    return fs.readFileSync(path.join(LOG_DIR, `${name}.log`), 'utf8').trim().split('\n').slice(-n).join('\n')
  } catch {
    return '(sem log)'
  }
}

function killGroup(pid, signal) {
  try {
    process.kill(-pid, signal)
  } catch {
    try {
      process.kill(pid, signal)
    } catch {
      // já saiu
    }
  }
}

async function stopProcess(pid) {
  if (!alive(pid)) return
  killGroup(pid, 'SIGTERM')
  for (let i = 0; i < 50 && alive(pid); i++) await sleep(100)
  if (alive(pid)) killGroup(pid, 'SIGKILL')
}

// ---------------------------------------------------------------- comandos
async function up() {
  if (Number(process.versions.node.split('.')[0]) < 22) fail(`Node 22+ é necessário (atual: ${process.version}). Instale o LTS: com nvm, \`nvm install && nvm use\` (lê o .nvmrc); com Homebrew, \`brew install node\`. Depois rode npm run up de novo.`)
  const state = readState()
  state.slug = SLUG
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })

  installDeps()
  installHook()

  // Portas: reaproveita as da última subida se o processo desta cópia ainda as ocupa ou se estão livres.
  const taken = new Set()
  const running = Object.fromEntries(SERVICES.map((s) => [s, alive(state.pids?.[s])]))
  if (running.api) taken.add(state.ports.api)
  if (running.web) taken.add(state.ports.web)
  const db = await startDatabase(state, taken)
  const apiPort = running.api ? state.ports.api : await pickPort(state.ports.api, 4100, taken)
  taken.add(apiPort)
  const webPort = running.web ? state.ports.web : await pickPort(state.ports.web, 5200, taken)
  state.ports.api = apiPort
  state.ports.web = webPort
  writeState(state)

  const apiUrl = `http://localhost:${apiPort}`
  const webUrl = `http://localhost:${webPort}`
  writeApiEnv({
    DATABASE_URL: db.url,
    DATABASE_URL_TEST: db.url.replace(/\/([^/?]+)(\?|$)/, '/$1_test$2'),
    PORT: apiPort,
    UPLOAD_DIR: UPLOAD_DIR,
    CORS_ORIGIN: webUrl,
  })

  const apiDir = path.join(ROOT, 'api')
  log('aplicando migrations')
  sh('npx', ['prisma', 'migrate', 'deploy'], { cwd: apiDir, env: { DATABASE_URL: db.url }, quiet: true })
  log('carregando a seed (idempotente)')
  sh('npx', ['tsx', '--env-file=.env', 'prisma/seed.ts'], { cwd: apiDir })

  const tsx = path.join(apiDir, 'node_modules', '.bin', 'tsx')
  const vite = path.join(ROOT, 'web', 'node_modules', '.bin', 'vite')
  state.pids = state.pids || {}
  const specs = {
    api: [tsx, ['watch', '--env-file=.env', 'src/main.ts'], apiDir, {}],
    worker: [tsx, ['watch', '--env-file=.env', 'src/jobs/triage-worker.ts'], apiDir, {}],
    web: [vite, ['--port', String(webPort), '--strictPort'], path.join(ROOT, 'web'), {
      BALCAO_WEB_PORT: String(webPort),
      BALCAO_API_PORT: String(apiPort),
    }],
  }
  for (const name of SERVICES) {
    if (running[name]) {
      log(`${name} já está no ar (pid ${state.pids[name]}), mantido`)
      continue
    }
    const [cmd, args, cwd, env] = specs[name]
    state.pids[name] = startProcess(name, cmd, args, cwd, env)
    log(`${name} iniciado (pid ${state.pids[name]})`)
  }
  writeState(state)

  if (!(await waitHttp(`http://127.0.0.1:${apiPort}/api/health`, 90000))) {
    console.error(tail('api'))
    fail(`API não respondeu em ${apiUrl}/api/health (log: .balcao/logs/api.log)`)
  }
  if (!(await waitHttp(`http://localhost:${webPort}/`, 60000))) {
    console.error(tail('web'))
    fail(`front não respondeu em ${webUrl} (log: .balcao/logs/web.log)`)
  }
  await sleep(1000)
  if (!alive(state.pids.worker)) {
    console.error(tail('worker'))
    fail('worker caiu ao subir (log: .balcao/logs/worker.log)')
  }

  console.log(`
Balcão no ar (cópia ${SLUG})
  API:     ${apiUrl}   (saúde: ${apiUrl}/api/health)
  Front:   ${webUrl}
  Banco:   ${db.label}
  Anexos:  ${UPLOAD_DIR}
  Worker:  pid ${state.pids.worker} (IA em modo ${readAiMode()})
  Logs:    ${LOG_DIR}
  Derrubar esta cópia: npm run down
`)
}

function readAiMode() {
  const line = fs.readFileSync(API_ENV, 'utf8').split('\n').find((l) => l.startsWith('AI_MODE='))
  return line ? line.slice('AI_MODE='.length) || 'fake' : 'fake'
}

async function down() {
  const state = readState()
  for (const name of [...SERVICES].reverse()) {
    const pid = state.pids?.[name]
    if (alive(pid)) {
      await stopProcess(pid)
      log(`${name} parado (pid ${pid})`)
    }
    if (state.pids) delete state.pids[name]
  }
  if (!EXTERNAL_PG && spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0) {
    const purge = process.argv.includes('--apagar-dados')
    compose(['down', ...(purge ? ['-v'] : [])], {}, { quiet: true, allowFail: true })
    log(`Postgres da cópia parado (projeto ${PROJECT}${purge ? ', volume apagado' : ', dados mantidos'})`)
  }
  if (process.argv.includes('--apagar-dados')) {
    fs.rmSync(UPLOAD_DIR, { recursive: true, force: true })
    log('anexos apagados')
  }
  writeState(state)
  log(`cópia ${SLUG} derrubada; outras cópias não foram tocadas`)
}

function status() {
  const state = readState()
  console.log(`Cópia ${SLUG} (projeto docker ${PROJECT}, banco ${DB_NAME})`)
  for (const name of SERVICES) {
    const pid = state.pids?.[name]
    console.log(`  ${name.padEnd(7)} ${alive(pid) ? `no ar (pid ${pid})` : 'parado'}`)
  }
  if (state.ports?.api) console.log(`  API:    http://localhost:${state.ports.api}`)
  if (state.ports?.web) console.log(`  Front:  http://localhost:${state.ports.web}`)
  console.log(`  Anexos: ${UPLOAD_DIR}`)
}

const cmd = process.argv[2]
if (cmd === 'up') await up()
else if (cmd === 'down') await down()
else if (cmd === 'status') status()
else fail('uso: node scripts/ambiente.mjs up|down|status')
