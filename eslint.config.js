import jsxA11y from 'eslint-plugin-jsx-a11y-x';
import react from '@eslint-react/eslint-plugin';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import { assertHinted, hintPlugin } from './tools/eslint-hint-rule.js';
import { safeTargetBlank } from './tools/eslint-target-blank.js';
import { hints } from './tools/eslint-hints.js';

const hintedReact = hintPlugin(react, '@eslint-react', hints);
const hintedHooks = hintPlugin(reactHooks, 'react-hooks', hints);
const hintedA11y = hintPlugin(jsxA11y, 'jsx-a11y-x', hints);

const reactRules = {
  // Automatic JSX runtime. Props are tested, and apostrophes in JSX text are allowed.
  ...jsxA11y.configs.recommended.rules,
  ...reactHooks.configs.flat.recommended.rules,
  '@eslint-react/no-missing-component-display-name': 'error',
  '@eslint-react/no-missing-key': 'error',
  '@eslint-react/jsx-no-comment-textnodes': 'error',
  '@eslint-react/jsx-no-children-prop': 'error',
  '@eslint-react/dom-no-dangerously-set-innerhtml-with-children': 'error',
  '@eslint-react/no-direct-mutation-state': 'error',
  '@eslint-react/dom-no-find-dom-node': 'error',
  '@eslint-react/dom-no-render-return-value': 'error',
  '@eslint-react/dom-no-render': 'error',
  '@eslint-react/dom-no-hydrate': 'error',
  '@eslint-react/dom-no-unknown-property': 'error',
  '@eslint-react/no-component-will-mount': 'error',
  '@eslint-react/no-unsafe-component-will-mount': 'error',
  '@eslint-react/no-component-will-receive-props': 'error',
  '@eslint-react/no-unsafe-component-will-receive-props': 'error',
  '@eslint-react/no-component-will-update': 'error',
  '@eslint-react/no-unsafe-component-will-update': 'error',
  'portfolio/safe-target-blank': 'error',
};
assertHinted({ ...reactRules, 'no-undef': 'error' }, hints);

const language = {
  ecmaVersion: 2022,
  sourceType: 'module',
  parserOptions: { ecmaFeatures: { jsx: true } },
};

const reactPlugins = {
  '@eslint-react': hintedReact,
  portfolio: hintPlugin({ rules: { 'safe-target-blank': safeTargetBlank } }, 'portfolio', hints),
  'react-hooks': hintedHooks,
  'jsx-a11y-x': hintedA11y,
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
    settings: { 'react-x': { version: '19.3.1' } },
    rules: { ...reactRules, 'no-undef': 'error' },
  },
  {
    files: ['tests/**/*.js', 'plugins/**/*.test.js', 'src/**/*.test.{js,jsx}'],
    plugins: reactPlugins,
    languageOptions: {
      ...language,
      globals: { ...globals.es2022, ...globals.node, ...browserGlobals },
    },
    settings: { 'react-x': { version: '19.3.1' } },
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
