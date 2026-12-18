// ESLint do Balcão: cobre G2 (lint), G5 (acesso a variáveis de ambiente) e a regra própria R2
// (endereço fixo fora de config/). As mensagens de G5 e R2 começam com o ID da regra:
// scripts/gates.mjs usa esse prefixo para classificar a violação. Nenhum arquivo de
// api/src ou web/src é ignorado; os blocos abaixo só definem ONDE cada regra vale.
import tseslint from 'typescript-eslint'

const TS = ['**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts']

// G5: process.env só em api/src/config/; import.meta.env só em web/src/config/.
const g5Api = [
  { selector: "MemberExpression[object.name='process'][property.name='env']", message: 'G5: process.env só pode ser lido em api/src/config/.' },
  { selector: "MemberExpression[object.name='process'][property.value='env']", message: 'G5: process.env só pode ser lido em api/src/config/.' },
  { selector: "MemberExpression[property.name='env'][object.property.name='process']", message: 'G5: process.env só pode ser lido em api/src/config/.' },
  { selector: "VariableDeclarator[id.type='ObjectPattern'][init.name='process']", message: 'G5: não desestruture process fora de api/src/config/.' },
  { selector: "CallExpression[callee.name='require'][arguments.0.value=/^(node:)?process$/]", message: 'G5: o módulo process só pode ser usado em api/src/config/.' },
]
const g5Web = [
  { selector: "MemberExpression[object.type='MetaProperty'][property.name='env']", message: 'G5: import.meta.env só pode ser lido em web/src/config/.' },
  { selector: "MemberExpression[object.type='MetaProperty'][property.value='env']", message: 'G5: import.meta.env só pode ser lido em web/src/config/.' },
  { selector: "VariableDeclarator[init.type='MetaProperty']", message: 'G5: não guarde import.meta fora de web/src/config/ (use web/src/config/).' },
  { selector: "VariableDeclarator[id.type='ObjectPattern'][init.type='MetaProperty']", message: 'G5: não desestruture import.meta fora de web/src/config/.' },
]
const g5ApiImports = {
  paths: [
    { name: 'process', message: 'G5: o módulo process só pode ser usado em api/src/config/.' },
    { name: 'node:process', message: 'G5: o módulo process só pode ser usado em api/src/config/.' },
  ],
}

// R2: endereço fixo (localhost, 127.0.0.1, 0.0.0.0) só em config/. Foi o que impediu duas
// cópias do Balcão de rodarem juntas (CORS e URL da API presos em localhost:5173/4000).
const R2_MSG = 'R2: endereço fixo só pode aparecer em config/ (cada cópia tem as suas portas).'
const r2 = [
  { selector: 'Literal[value=/localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0/]', message: R2_MSG },
  { selector: 'TemplateElement[value.raw=/localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0/]', message: R2_MSG },
]

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', 'kit-gates/**', 'harness/violacoes/**', 'blackbox/**'],
  },
  {
    files: TS,
    extends: [tseslint.configs.recommended],
    linterOptions: {
      // Supressão não vale: comentário eslint-disable vira erro.
      noInlineConfig: true,
      reportUnusedDisableDirectives: 'error',
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { args: 'all', argsIgnorePattern: '^_', caughtErrors: 'all' }],
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-ignore': true, 'ts-nocheck': true, 'ts-expect-error': true }],
    },
  },
  {
    files: ['api/src/**/*.ts'],
    ignores: ['api/src/config/**'],
    rules: {
      'no-restricted-syntax': ['error', ...g5Api, ...r2],
      'no-restricted-imports': ['error', g5ApiImports],
    },
  },
  {
    files: ['web/src/**/*.ts', 'web/src/**/*.tsx'],
    ignores: ['web/src/config/**'],
    rules: {
      'no-restricted-syntax': ['error', ...g5Web, ...r2],
    },
  },
)
