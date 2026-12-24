import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: import.meta.dirname });
export default [
  { ignores: [".next/**", "node_modules/**", "public/**", "android/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  { linterOptions: { reportUnusedDisableDirectives: "off" } },
  { files: ["**/*.cjs"], rules: { "@typescript-eslint/no-require-imports": "off" } },
  // Photos come from our own resizer (lib/images), so plain <img> is right here.
  { rules: { "@next/next/no-img-element": "off", "react/no-unescaped-entities": "off", "import/no-anonymous-default-export": "off", "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }] } },
];
