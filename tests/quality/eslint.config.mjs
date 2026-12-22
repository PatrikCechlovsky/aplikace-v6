import hooks from 'eslint-plugin-react-hooks'
import parser from '@typescript-eslint/parser'

export default [
  { ignores: ['**/node_modules/**', '**/.next/**', '**/test-results/**'] },
  {
    files: ['**/*.{js,jsx,cjs,mjs,ts,tsx}'],
    languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    plugins: { 'react-hooks': hooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn',
      'no-debugger': 'error', 'no-dupe-keys': 'error', 'no-duplicate-case': 'error',
      'no-cond-assign': 'error', 'no-unsafe-finally': 'error', 'no-unreachable': 'error',
      'no-async-promise-executor': 'error', 'no-unsafe-optional-chaining': 'error',
      'no-self-assign': 'error', 'no-empty-pattern': 'error', 'no-fallthrough': 'error',
      'no-eval': 'error', 'no-implied-eval': 'error', 'no-new-func': 'error',
      'no-constant-binary-expression': 'error', 'use-isnan': 'error'
    }
  }
]
