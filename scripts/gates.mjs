#!/usr/bin/env node
// Gates do Balcão. Roda TODAS as verificações (em paralelo, sem parar na primeira falha) e
// termina com a lista de violações: uma linha por violação, "ID arquivo [detalhe]".
// Sai com 1 se qualquer regra falhar ou se alguma ferramenta não rodar.
//
// Uso: node scripts/gates.mjs            -> todas as regras
//      node scripts/gates.mjs G1 G2      -> só as regras pedidas (o hook usa a lista explícita)
//
// Regra -> ferramenta:
//   G1 tsc (api e web)            G2 ESLint                 G3 Vitest (api/src/**/*.test.ts)
//   G4 G6 G7 G8 G9 R1 dependency-cruiser                    G5 R2 ESLint (no-restricted-syntax)
//   G10 knip
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ALL = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G10', 'R1', 'R2']
const wanted = new Set(process.argv.slice(2).length ? process.argv.slice(2).map((a) => a.toUpperCase()) : ALL)
for (const id of wanted) {
  if (!ALL.includes(id)) {
    console.error(`Regra desconhecida: ${id}. Regras: ${ALL.join(' ')}`)
    process.exit(2)
  }
}
const TMP = mkdtempSync(path.join(tmpdir(), 'balcao-gates-'))
const bin = (dir, name) => path.join(ROOT, dir, 'node_modules', '.bin', name)
const rel = (p) => path.relative(ROOT, path.resolve(ROOT, p)).split(path.sep).join('/')

function run(cmd, args, cwd = ROOT) {
  return new Promise((resolve) => {
    if (!existsSync(cmd)) {
      resolve({ code: 127, out: `ferramenta não instalada: ${rel(cmd)} (rode npm run up ou npm ci)` })
      return
    }
    const child = spawn(cmd, args, { cwd, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' } })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('error', (err) => resolve({ code: 127, out: String(err) }))
    child.on('close', (code) => resolve({ code: code ?? 1, out }))
  })
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

// Cada verificação devolve { name, ids, violations: [{id, file, extra, detail}], broken }
const checks = []

function tsc(pkg) {
  return async () => {
    const r = await run(bin(pkg, 'tsc'), ['--noEmit', '--pretty', 'false', '-p', path.join(ROOT, pkg)])
    const violations = []
    for (const line of r.out.split('\n')) {
      const m = line.match(/^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/)
      // tsc imprime o caminho relativo ao diretório em que roda (a raiz), não ao projeto.
      if (m) violations.push({ id: 'G1', file: rel(m[1]), detail: `${m[2]}:${m[3]} ${m[4]} ${m[5]}` })
    }
    return { name: `tsc ${pkg}`, violations, broken: r.code !== 0 && !violations.length ? r.out : null, brokenId: 'G1', target: pkg }
  }
}
if (wanted.has('G1')) checks.push(tsc('api'), tsc('web'))

if (['G2', 'G5', 'R2'].some((id) => wanted.has(id))) {
  checks.push(async () => {
    const out = path.join(TMP, 'eslint.json')
    const r = await run(bin('.', 'eslint'), ['api', 'web', '--max-warnings', '0', '-f', 'json', '-o', out])
    const data = readJson(out)
    const violations = []
    for (const f of data || []) {
      for (const m of f.messages) {
        const pref = m.message.match(/^(G5|R2):/)
        const id = pref ? pref[1] : 'G2'
        violations.push({ id, file: rel(f.filePath), detail: `${m.line}:${m.column} ${m.ruleId || 'parse'} ${m.message}` })
      }
    }
    return { name: 'eslint', violations, broken: !data ? r.out : null, brokenId: 'G2', target: 'eslint' }
  })
}

if (wanted.has('G3')) {
  checks.push(async () => {
    const out = path.join(TMP, 'vitest.json')
    const r = await run(bin('api', 'vitest'), ['run', '--reporter=json', `--outputFile=${out}`], path.join(ROOT, 'api'))
    const data = readJson(out)
    const violations = []
    for (const t of data?.testResults || []) {
      if (t.status !== 'passed') {
        const failed = (t.assertionResults || []).filter((a) => a.status === 'failed').map((a) => a.fullName)
        violations.push({ id: 'G3', file: rel(t.name), detail: failed.length ? failed.join('; ') : (t.message || '').split('\n')[0] })
      }
    }
    const broken = !data || (r.code !== 0 && !violations.length) ? r.out : null
    return { name: 'vitest api', violations, broken, brokenId: 'G3', target: 'api' }
  })
}

if (['G4', 'G6', 'G7', 'G8', 'G9', 'R1'].some((id) => wanted.has(id))) {
  checks.push(async () => {
    const out = path.join(TMP, 'depcruise.json')
    const r = await run(bin('.', 'depcruise'), [
      'api/src', 'api/prisma', 'api/test', 'web/src', 'web/vite.config.ts',
      '--config', '.dependency-cruiser.cjs', '--output-type', 'json', '--output-to', out,
    ])
    const data = readJson(out)
    const violations = []
    for (const v of data?.summary?.violations || []) {
      const id = v.rule.name.split('-')[0]
      const via = v.cycle ? v.cycle.map((c) => (typeof c === 'string' ? c : c.name)).join(' -> ') : v.to
      violations.push({ id, file: rel(v.from), detail: `importa ${via} (${v.rule.name})` })
    }
    return { name: 'dependency-cruiser', violations, broken: !data ? r.out : null, brokenId: 'G4', target: 'depcruise' }
  })
}

if (wanted.has('G10')) {
  checks.push(async () => {
    const r = await run(bin('.', 'knip'), ['--reporter', 'json', '--no-progress'])
    let data = null
    try {
      data = JSON.parse(r.out.slice(r.out.indexOf('{')))
    } catch {
      data = null
    }
    const violations = []
    for (const f of data?.files || []) violations.push({ id: 'G10', file: rel(f), detail: 'arquivo sem uso' })
    for (const issue of data?.issues || []) {
      const file = rel(issue.file)
      for (const [kind, label] of [
        ['dependencies', 'dependência sem uso'],
        ['devDependencies', 'devDependency sem uso'],
        ['optionalPeerDependencies', 'peer opcional sem uso'],
        ['unlisted', 'dependência não declarada'],
        ['unresolved', 'import não resolvido'],
        ['binaries', 'binário não declarado'],
      ]) {
        for (const d of issue[kind] || []) violations.push({ id: 'G10', file, extra: d.name, detail: label })
      }
      for (const [kind, label] of [
        ['exports', 'export sem uso'],
        ['types', 'tipo exportado sem uso'],
        ['nsExports', 'export sem uso'],
        ['nsTypes', 'tipo exportado sem uso'],
        ['duplicates', 'export duplicado'],
      ]) {
        for (const e of issue[kind] || []) {
          const name = Array.isArray(e) ? e.map((x) => x.name).join('|') : e.name
          violations.push({ id: 'G10', file, extra: name, detail: `${label}${e.line ? ` (linha ${e.line})` : ''}` })
        }
      }
      for (const [en, members] of Object.entries(issue.enumMembers || {})) {
        for (const m of members) violations.push({ id: 'G10', file, extra: `${en}.${m.name}`, detail: 'membro de enum sem uso' })
      }
    }
    return { name: 'knip', violations, broken: !data ? r.out : null, brokenId: 'G10', target: 'knip' }
  })
}

const results = await Promise.all(checks.map((c) => c()))
rmSync(TMP, { recursive: true, force: true })

const lines = []
let broken = false
for (const r of results) {
  const mine = r.violations.filter((v) => wanted.has(v.id))
  console.log(`\n== ${r.name}: ${r.broken ? 'NÃO RODOU' : mine.length ? `${mine.length} problema(s)` : 'ok'}`)
  for (const v of mine) console.log(`   ${v.file}${v.extra ? ` [${v.extra}]` : ''}: ${v.detail}`)
  if (r.broken) {
    broken = true
    console.log(r.broken.trim().split('\n').slice(-25).map((l) => `   | ${l}`).join('\n'))
    lines.push(`${r.brokenId} ${r.target} (a ferramenta não rodou; veja acima)`)
  }
  for (const v of mine) lines.push(`${v.id} ${v.file}${v.extra ? ` ${v.extra}` : ''}`)
}

const order = (l) => ALL.indexOf(l.split(' ')[0])
const unique = [...new Set(lines)].sort((a, b) => order(a) - order(b) || a.localeCompare(b))
console.log('')
if (!unique.length && !broken) {
  console.log(`Gates OK: ${[...wanted].join(' ')}`)
  process.exit(0)
}
console.log(`Violações (${unique.length}):`)
for (const l of unique) console.log(l)
process.exit(1)
