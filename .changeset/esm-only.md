---
"rpc-anywhere": major
---

The package is now ESM only. In Node.js, it needs version 22.12 or later, which can also load ES modules with `require()`. If you use a tool that can't, switch to `import()`.

In TypeScript, `moduleResolution` has to be `bundler`, `node16` or `nodenext`. The old `node` (or `node10`), which TypeScript 5 uses by default with `"module": "commonjs"`, can't find the package. If your files compile to CommonJS, use `"module": "nodenext"` with TypeScript 5.8 or later.
