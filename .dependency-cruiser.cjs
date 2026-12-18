// dependency-cruiser do Balcão: regras de camada G4, G6, G7, G8, G9 e a regra própria R1.
// O nome de cada regra começa com o ID; scripts/gates.mjs usa esse prefixo na lista final.
// tsPreCompilationDeps: true faz o cruiser enxergar imports só de tipo (import type ...),
// que o TypeScript apaga na compilação. Sem isso G6 e G8 deixam passar `import type`.
const PRISMA = '(^|/)(@prisma/client|\\.prisma/client)(/|$)'

module.exports = {
  forbidden: [
    {
      name: 'G4-http-sem-prisma-nem-repositorio',
      comment: 'A camada http/ fala com services/, nunca com o banco nem com repositórios.',
      severity: 'error',
      from: { path: '^api/src/http/' },
      to: { path: [PRISMA, '^api/src/repositories/'] },
    },
    {
      name: 'G6-servico-sem-express-multer-http',
      comment: 'services/ não conhece o transporte: nada de express, multer ou api/src/http/ (nem import type).',
      severity: 'error',
      from: { path: '^api/src/services/' },
      to: { path: ['(^|/)node_modules/(@types/)?(express|multer)(/|$)', '^(express|multer)($|/)', '^api/src/http/'] },
    },
    {
      name: 'G7-openai-so-em-integrations',
      comment: 'O pacote openai só é importado em api/src/integrations/.',
      severity: 'error',
      from: { path: '^(api|web)/', pathNot: '^api/src/integrations/' },
      to: { path: ['(^|/)node_modules/openai(/|$)', '^openai($|/)'] },
    },
    {
      name: 'G8-web-nao-importa-api',
      comment: 'O front não importa nada de api/, nem tipo. Tipos compartilhados são declarados em web/.',
      severity: 'error',
      from: { path: '^web/' },
      to: { path: '^api/' },
    },
    {
      name: 'G9-sem-import-circular',
      comment: 'Nenhum ciclo de imports em api/src/ nem em web/src/.',
      severity: 'error',
      from: { path: '^(api|web)/src/' },
      to: { circular: true },
    },
    {
      name: 'R1-prisma-so-em-repositories',
      comment:
        'Regra própria: @prisma/client só em api/src/repositories/. O worker criava o próprio PrismaClient lendo process.env e ignorava a config.',
      severity: 'error',
      from: { path: '^api/src/', pathNot: '^api/src/repositories/' },
      to: { path: PRISMA },
    },
  ],
  options: {
    // NÃO coloque node_modules em `exclude`: isso apaga do grafo os imports de pacotes npm e
    // desliga G6 (express/multer), G7 (openai) e R1 (@prisma/client) sem nenhum aviso
    // (docs/incidentes.md #2). doNotFollow só evita entrar nos pacotes.
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)dist/' },
    tsPreCompilationDeps: true,
    combinedDependencies: false,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.json', '.d.ts'],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
}
