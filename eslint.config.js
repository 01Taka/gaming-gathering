import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  { ignores: ["dist", "node_modules"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "simple-import-sort": simpleImportSort,
    },
    rules: {
      // --- チーム開発おすすめ設定 ---
      // 1. 等価演算子の強制
      eqeqeq: ["error", "always"],

      // 画面の確認・警告は、制作ページの ask.ts の関数で出す（ブラウザの alert・confirm・prompt は使わない）
      "no-alert": "error",

      // 2. デバッグコード防止
      "no-console": ["warn", { allow: ["warn", "error"] }],
      "no-debugger": "error",

      // 3. 型インポートの強制
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],

      // 4. 未使用変数の許容ルール（_始まりはOK）
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],

      // 5. importの自動ソート
      "simple-import-sort/imports": "error",
      "simple-import-sort/exports": "error",

      "no-irregular-whitespace": ["error", { skipTemplates: true }], // 画面の文では全角の空白を使う
    },
  },
  { ...reactHooks.configs.flat.recommended, files: ["**/*.{ts,tsx}"] },
  {
    // 制作ページ・サイト・ビルド・テストの JavaScript。書き忘れた import などを見つける
    extends: [js.configs.recommended],
    files: ["apps/**/*.js", "scripts/**/*.mjs", "tests/**/*.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      "no-alert": "error",
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-irregular-whitespace": ["error", { skipTemplates: true }], // 画面の文では全角の空白を使う
      "no-useless-assignment": "off", // try の前に初期値を書く形を使う
    },
  },
]);
