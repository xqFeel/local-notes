import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

const PUBLIC_API_BARRIER = [
  {
    group: ['@local-notes/*/src/*', '@local-notes/*/src'],
    message: 'Import workspace packages through their public package entry.',
  },
]

const MODULE_PUBLIC_API_BARRIER = [
  {
    group: ['@/modules/*/*', '@/modules/*/*/**'],
    message: 'Import feature modules through their public index (for example @/modules/activity).',
  },
  ...PUBLIC_API_BARRIER,
]

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      'vault/**',
      'testVault/**',
      '.notes/**',
      'docs/**',
      'scripts/**',
      'apps/desktop/scripts/**',
      'apps/desktop/release/**',
      'apps/web/vite-plugins/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: MODULE_PUBLIC_API_BARRIER }],
    },
  },
  {
    files: ['packages/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: PUBLIC_API_BARRIER }],
    },
  },
)
