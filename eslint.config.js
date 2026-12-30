import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/**', 'output/**', '.local/**', '.wrangler/**'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-unused-vars': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      'no-shadow': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ClassDeclaration, ClassExpression',
          message: 'Use plain functions instead of classes.',
        },
      ],
    },
  },
  {
    files: ['src/**'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['*.js', 'scripts/**'],
    languageOptions: { globals: globals.node },
  },
  {
    // The server library calls for classes.
    files: ['server/**'],
    languageOptions: {
      globals: {
        ...globals.serviceworker,
        WebSocketPair: 'readonly',
        WebSocketRequestResponsePair: 'readonly',
      },
    },
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    // Callbacks passed to page.evaluate run in the browser.
    files: ['scripts/**'],
    languageOptions: { globals: globals.browser },
  },
  {
    // Every computer in a room must build and change the level the same way.
    files: [
      'src/levels/**',
      'src/world/**',
      'src/game/terrain.js',
      'src/net/protocol.js',
      'src/net/terrain-code.js',
    ],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Derive it from the position.',
        },
      ],
      'no-restricted-globals': ['error', 'Date', 'performance'],
    },
  },
  {
    files: ['src/**'],
    ignores: ['src/game/terrain.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/craters.js'],
              message: 'Change the terrain through game/terrain.js.',
            },
          ],
        },
      ],
    },
  },
];
