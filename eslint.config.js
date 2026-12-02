import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'
import eslintConfigPrettier from 'eslint-config-prettier'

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
    // TEST-ARCHITECTURE §5: in the new folders, time is read only through the injected Clock; only
    // src/clock calls the real timers. The existing folders join in #188.
    files: [
      'src/{store,fixture,transport,view,commands,write,shell,live}/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['setTimeout', 'setInterval', 'requestAnimationFrame'].map(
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
          ['setTimeout', 'setInterval', 'requestAnimationFrame'].map(
            (property) => ({
              object,
              property,
              message:
                'Use the injected Clock (src/clock), not the real timer.',
            })
          )
        ),
      ],
    },
  },
  eslintConfigPrettier,
])
