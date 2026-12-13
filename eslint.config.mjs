import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import eslintConfigPrettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dev-dist/**',
      '**/node_modules/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['packages/sim/src/**/*.ts'],
    languageOptions: {
      globals: globals.es2022,
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'three', message: 'packages/sim must have zero Three.js imports.' },
            { name: 'howler', message: 'packages/sim must have zero audio library imports.' },
            { name: 'ws', message: 'packages/sim must have zero WebSocket imports.' },
          ],
          patterns: [
            {
              group: ['node:*'],
              message: 'packages/sim must be platform-agnostic with zero Node built-ins.',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Use SeededRng inside packages/sim for determinism.',
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'packages/sim must not access browser globals.' },
        { name: 'document', message: 'packages/sim must not access DOM globals.' },
        { name: 'navigator', message: 'packages/sim must not access navigator.' },
        { name: 'requestAnimationFrame', message: 'packages/sim must not use RAF.' },
        { name: 'performance', message: 'packages/sim must not use wall-clock performance.' },
        { name: 'localStorage', message: 'packages/sim must not use localStorage.' },
        { name: 'setTimeout', message: 'packages/sim must not schedule timers.' },
        { name: 'setInterval', message: 'packages/sim must not schedule intervals.' },
      ],
    },
  },
  {
    files: ['apps/client/**/*.ts'],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['apps/server/**/*.ts', 'packages/sim/scripts/**/*.ts', 'e2e/**/*.ts'],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ['vitest.config.ts', 'playwright.config.ts', 'eslint.config.mjs'],
    languageOptions: {
      globals: globals.node,
    },
  },
  eslintConfigPrettier,
);
