import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default [
  {
    ignores: [
      "dist/**/*",
      "frontend/dist/**/*",
      "node_modules/**/*",
      "frontend/node_modules/**/*",
      "backend/**/*",
    ],
  },
  firebaseRulesPlugin.configs["flat/recommended"],
];
