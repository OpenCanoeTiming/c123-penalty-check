import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'
import eslintConfigPrettier from 'eslint-config-prettier'

const TIMER_GLOBALS = [
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
  'clearTimeout',
  'clearInterval',
  'cancelAnimationFrame',
]

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },
  {
    // TEST-ARCHITECTURE §5: time is read only through the injected Clock; only src/clock calls the
    // real timers.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/clock/**'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...TIMER_GLOBALS.map(
          (name) => ({
            name,
            message: 'Use the injected Clock (src/clock), not the real timer.',
          })
        ),
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Date',
          property: 'now',
          message: 'Use Clock.now() (src/clock).',
        },
        {
          object: 'performance',
          property: 'now',
          message: 'Use Clock.now() (src/clock).',
        },
        ...['window', 'globalThis', 'self'].flatMap((object) =>
          TIMER_GLOBALS.map(
            (property) => ({
              object,
              property,
              message:
                'Use the injected Clock (src/clock), not the real timer.',
            })
          )
        ),
      ],
      'no-restricted-syntax': [
        'error',
        {
          // window.performance.now(), globalThis.Date.now()
          selector:
            "MemberExpression[property.name='now'][object.type='MemberExpression'][object.property.name=/^(performance|Date)$/]",
          message: 'Use Clock.now() (src/clock).',
        },
        {
          selector:
            "CallExpression[callee.object.name='AbortSignal'][callee.property.name='timeout']",
          message: 'Use the injected Clock (src/clock) and abort from its timer.',
        },
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Use Clock.now() (src/clock).',
        },
      ],
    },
  },
  eslintConfigPrettier,
])
