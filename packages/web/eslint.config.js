import js from '@eslint/js'
import globals from 'globals'
import reactPlugin from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import prettierConfig from 'eslint-config-prettier'

// ── Échelle typographique (voir src/index.css) ──
// Six pas : 10, 11, 12 (text-xs), 14 (text-sm), 16 (text-base), 20
// (text-xl). Le Desk en comptait seize, dont 10, 10.5, 11, 12 et 13 px :
// des écarts trop faibles pour faire une hiérarchie, assez nombreux pour
// faire du désordre. Seuls 10px et 11px restent autorisés en valeur libre,
// faute de classe Tailwind équivalente.
const TAILLE_TEXTE = {
  selector: "Literal[value=/text-\\[(?!10px\\]|11px\\])[0-9.]+px\\]/]",
  message:
    "Taille de texte hors échelle. Six pas seulement : text-[10px], text-[11px], text-xs, text-sm, text-base, text-xl. Voir l'échelle typographique dans src/index.css.",
}

// ── Plancher tactile de 44 px ──
// La règle CSS du projet (src/index.css) ne couvre que `button` et
// `.ui-btn`. Un <a>, un <Link> ou un <NavLink> cliquable passe donc à
// travers, et c'est l'oubli le plus répété du dépôt : cinq fois, toujours
// sur une ligne de navigation. D'où cette règle.
//
// Elle ne vise que les éléments qui ont l'allure d'une ligne cliquable
// (padding vertical, hauteur, ou disposition en ligne), et laisse passer
// ce que la feuille de style plancher déjà : les classes `ui-btn` et
// `rail-item`, et les rôles button, tab et menuitem. <label> en est exclu :
// il sert surtout d'étiquette de champ, et l'inclure levait 300 cas.
const PLANCHER_TACTILE = {
  selector:
    'JSXOpeningElement[name.name=/^(a|Link|NavLink)$/]' +
    ':has(JSXAttribute[name.name="className"] Literal[value=/\\b(py-|h-|flex items-center)/])' +
    ':not(:has(JSXAttribute[name.name="className"] Literal[value=/\\b(ui-btn|rail-item)\\b/]))' +
    ':not(:has(JSXAttribute[name.name="role"] Literal[value=/^(button|tab|menuitem)$/]))' +
    ':not(:has(Property[key.name="minHeight"]))' +
    ':not(:has(Property[key.value="minHeight"]))',
  message:
    "Cible tactile sans plancher : ajouter style={{ minHeight: 44 }}. Le plancher CSS de src/index.css ne vise que button, .ui-btn, .rail-item et les rôles button, tab et menuitem ; un <a>, <Link> ou <NavLink> cliquable qui n'en porte aucun doit le poser lui-même. Si l'élément n'est pas une cible tactile (lien dans un paragraphe), désactiver la règle sur la ligne avec un commentaire qui dit pourquoi.",
}

export default [
  // ── Fichiers ignorés ──
  { ignores: ['dist/', 'node_modules/', 'public/', '*.config.js'] },

  // ── Config de base JS ──
  js.configs.recommended,

  // ── React : détecte que <Foo /> utilise la variable Foo ──
  reactPlugin.configs.flat.recommended,
  reactPlugin.configs.flat['jsx-runtime'],

  // ── Config React + Hooks ──
  {
    files: ['src/**/*.{js,jsx}'],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.es2021,
      },
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    settings: {
      react: { version: 'detect' },
    },
    rules: {
      // ── React ──
      'react/react-in-jsx-scope': 'off',        // React 18 n'a plus besoin de l'import
      'react/prop-types': 'off',                 // Pas de PropTypes (futur TypeScript)
      'react/jsx-no-target-blank': 'warn',       // Sécurité: rel="noopener"
      'react/no-unescaped-entities': 'warn',     // Entités HTML dans JSX

      // ── React Hooks ──
      'react-hooks/rules-of-hooks': 'error',     // Règles des hooks obligatoires
      'react-hooks/exhaustive-deps': 'warn',     // Dépendances useEffect/useMemo

      // ── React Refresh (Vite HMR) ──
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],

      // ── Qualité JS ──
      'no-unused-vars': ['warn', {
        argsIgnorePattern: '^_',                  // Autorise _unused
        varsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_',
      }],
      'no-console': ['warn', {
        allow: ['warn', 'error'],                 // console.log → warning
      }],
      'no-debugger': 'error',                     // Pas de debugger en prod
      'no-duplicate-imports': 'error',            // Imports dupliqués interdits
      'no-var': 'error',                          // const/let uniquement
      'prefer-const': 'warn',                     // const quand pas de réassignation
      'eqeqeq': ['error', 'always', { null: 'ignore' }], // === obligatoire, sauf == null (idiome JS)
      'no-implicit-coercion': 'warn',             // Pas de !!x, +x, etc.
      'curly': ['warn', 'multi-line'],            // Accolades pour les blocs multi-lignes

      // ── Échelle typographique (voir src/index.css) ──
      // Six pas : 10, 11, 12 (text-xs), 14 (text-sm), 16 (text-base),
      // 20 (text-xl). Le Desk en comptait seize, dont 10, 10.5, 11, 12 et
      // 13 px : des écarts trop faibles pour faire une hiérarchie, assez
      // nombreux pour faire du désordre. Seuls 10px et 11px restent
      // autorisés en valeur libre, faute de classe Tailwind équivalente.
      'no-restricted-syntax': ['error', TAILLE_TEXTE],
    },
  },

  // ── Plancher tactile, sur les surfaces de navigation ──
  // Voir le commentaire de PLANCHER_TACTILE plus haut : la règle est
  // bloquante ici, là où l'oubli s'est répété cinq fois. Ailleurs dans le
  // Desk elle lèverait 68 cas préexistants, qui sont une vraie dette
  // d'accessibilité mais une reprise à part. Quand cette dette sera
  // épongée, déplacer PLANCHER_TACTILE dans le bloc ci-dessus et
  // supprimer celui-ci.
  {
    files: [
      'src/components/Layout.jsx',
      'src/components/ProjectSideNav.jsx',
      'src/components/GlobalNavDrawer.jsx',
    ],
    rules: {
      'no-restricted-syntax': ['error', TAILLE_TEXTE, PLANCHER_TACTILE],
    },
  },

  // ── Désactive les règles de formatage (Prettier gère) ──
  prettierConfig,
]
