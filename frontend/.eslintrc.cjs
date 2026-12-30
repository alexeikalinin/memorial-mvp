module.exports = {
  root: true,
  env: { browser: true, es2020: true },
  extends: [
    'eslint:recommended',
    'plugin:react/recommended',
    'plugin:react/jsx-runtime',
    'plugin:react-hooks/recommended',
  ],
  // The preview bundle is generated from the linted JSX entry.
  ignorePatterns: ['dist', '.eslintrc.cjs', 'public/memorial-editor-preview.js'],
  overrides: [
    { files: ['vite.config.js'], env: { node: true } },
    // Standalone createRoot entry, outside the Vite refresh graph.
    { files: ['appearance-preview-entry.jsx'], rules: { 'react-refresh/only-export-components': 'off' } },
    { files: ['src/components/ApiMediaImage.jsx'], rules: {
      // React 18 forwards this native attribute in lowercase.
      'react/no-unknown-property': ['error', { ignore: ['fetchpriority'] }],
    } },
  ],
  parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
  settings: { react: { version: '18.2' } },
  plugins: ['react-refresh'],
  rules: {
    'react-refresh/only-export-components': [
      'warn',
      { allowConstantExport: true, allowExportNames: [
        'useAuth', 'useLanguage', 'ONBOARDING_STEPS', 'APPEARANCE_FONTS',
        'FLOWER_TYPES', 'FLOWER_COLORS', 'CANDLE_TYPES', 'appearanceDefaults',
        'normalizeAppearance', 'flowerLabel', 'candleLabel', 'signDescription',
      ] },
    ],
    'react/prop-types': 'off',
  },
}

