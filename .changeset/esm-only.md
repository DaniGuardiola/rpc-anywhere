---
"rpc-anywhere": major
---

The package is now ESM only. In Node.js, it needs version 22.12 or later, which can also load ES modules with `require()`. If you use a tool that can't, switch to `import()`.

TypeScript files that compile to CommonJS with `"module": "nodenext"` need TypeScript 5.8 or later. In Jest, set `transformIgnorePatterns` to `["/node_modules/(?!(.pnpm|rpc-anywhere)/)"]`, so that Babel transforms the package. The Babel config has to be a `babel.config.js`.
