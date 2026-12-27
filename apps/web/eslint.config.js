import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Forbids imports whose path matches, so that dependencies keep pointing one way. */
function forbidImports(files, regex, message) {
  return { files, rules: { 'no-restricted-imports': ['error', { patterns: [{ regex, message }] }] } };
}

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // `const { secret: _secret, ...rest } = value` is how we drop a field.
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
    },
  },
  // app -> features -> session, payments, components -> api, analytics -> utils, config
  forbidImports(
    ['src/features/**'],
    '^\\.\\./(?!\\.\\./)|/app/',
    'A feature must not import the app or another feature. Move shared code to session, payments, components or utils.',
  ),
  forbidImports(
    ['src/{session,payments,components}/**'],
    '/(app|features)/',
    'Shared modules must not know the app or its features.',
  ),
  forbidImports(
    ['src/{api,analytics,utils,config}/**'],
    '/(app|features|session|payments|components)/',
    'This layer must stay usable without React and without a session.',
  ),
);
