import jsxA11y from 'eslint-plugin-jsx-a11y';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import { assertHinted, hintPlugin } from './tools/eslint-hint-rule.js';
import { hints } from './tools/eslint-hints.js';

const hintedReact = hintPlugin(react, 'react', hints);
const hintedHooks = hintPlugin(reactHooks, 'react-hooks', hints);
const hintedA11y = hintPlugin(jsxA11y, 'jsx-a11y', hints);

const reactRules = {
  ...react.configs.flat.recommended.rules,
  ...react.configs.flat['jsx-runtime'].rules,
  ...jsxA11y.flatConfigs.recommended.rules,
  ...reactHooks.configs.flat.recommended.rules,
  // Apostrophes in JSX text are fine in React. Write the character; do not use &apos;.
  'react/no-unescaped-entities': 'off',
  // This project has no PropTypes. Cover props with tests.
  'react/prop-types': 'off',
  'react/jsx-no-target-blank': ['error', {
    allowReferrer: false,
    enforceDynamicLinks: 'always',
  }],
};
assertHinted({ ...reactRules, 'no-undef': 'error' }, hints);

const language = {
  ecmaVersion: 2022,
  sourceType: 'module',
  parserOptions: { ecmaFeatures: { jsx: true } },
};

const reactPlugins = {
  react: hintedReact,
  'react-hooks': hintedHooks,
  'jsx-a11y': hintedA11y,
};

// Vite replaces process.env in browser bundles. Do not read other Node globals there.
const browserGlobals = { ...globals.browser, process: 'readonly' };

export default [
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'convex/_generated/**',
      '.kiro/**',
      '.agents/skills/**',
      '.claude/skills/**',
      'coverage/**',
      'playwright-output/**',
      'qa-artifacts/**',
    ],
  },
  {
    files: ['src/**/*.{js,jsx}'],
    plugins: reactPlugins,
    languageOptions: { ...language, globals: { ...globals.es2022, ...browserGlobals } },
    settings: { react: { version: '19.3' } },
    rules: { ...reactRules, 'no-undef': 'error' },
  },
  {
    files: ['tests/**/*.js', 'plugins/**/*.test.js', 'src/**/*.test.{js,jsx}'],
    plugins: reactPlugins,
    languageOptions: {
      ...language,
      globals: { ...globals.es2022, ...globals.node, ...browserGlobals },
    },
    settings: { react: { version: '19.3' } },
    rules: { ...reactRules, 'no-undef': 'error' },
  },
  {
    // These effects sync stored consent, motion visibility and one-time form announcements.
    files: [
      'src/components/CookieConsentBanner.jsx',
      'src/components/Hero.jsx',
      'src/components/Layout.jsx',
      'src/pages/Contact.jsx',
    ],
    rules: { 'react-hooks/set-state-in-effect': 'off' },
  },
  {
    // The compiler treats the gallery's createElement alias as a possible ref read.
    files: ['src/components/CaseStudyGallery.js'],
    rules: { 'react-hooks/refs': 'off' },
  },
  {
    // Extension service-worker callbacks use the chrome.* API.
    files: [
      'tests/qa/fixtures/browser-zoom-extension/**/*.js',
      'tests/qa/qa-browser-zoom.js',
    ],
    languageOptions: { globals: { chrome: 'readonly' } },
  },
  {
    files: [
      'tools/**/*.js',
      'plugins/vite-plugin-*.js',
      '*.config.js',
      'eslint.config.js',
    ],
    languageOptions: {
      ...language,
      globals: { ...globals.es2022, ...globals.node },
    },
    rules: { 'no-undef': 'error' },
  },
  {
    // page.evaluate callbacks in this runner execute in the browser.
    files: ['tools/run-case-study-collection-qa.js'],
    languageOptions: { globals: { ...browserGlobals } },
  },
];
