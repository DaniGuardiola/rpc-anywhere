import { resolve } from "node:path";

import { expect, test } from "bun:test";
import ts from "typescript";

const root = resolve(import.meta.dir, "../..");

/**
 * Type checks files that only exist in memory as if they were in a project that
 * depends on this package, and returns the errors in them.
 */
function typeCheck(
  sources: Record<string, string>,
  options: ts.CompilerOptions,
) {
  const files = new Map(
    Object.entries(sources).map(([name, text]) => [`${root}/${name}`, text]),
  );
  const compilerOptions: ts.CompilerOptions = {
    module: ts.ModuleKind.NodeNext,
    target: ts.ScriptTarget.ESNext,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    paths: { "rpc-anywhere": [`${root}/src/index.ts`] },
    ...options,
  };
  const host = ts.createCompilerHost(compilerOptions);
  const { fileExists, readFile } = host;
  host.fileExists = (name) => files.has(name) || fileExists(name);
  host.readFile = (name) => files.get(name) ?? readFile(name);
  const program = ts.createProgram([...files.keys()], compilerOptions, host);
  return [...files.keys()]
    .flatMap((name) =>
      ts.getPreEmitDiagnostics(program, program.getSourceFile(name)),
    )
    .map(({ messageText }) =>
      ts.flattenDiagnosticMessageText(messageText, "\n"),
    );
}

async function readCodeBlocks(path: string) {
  const text = await Bun.file(`${root}/${path}`).text();
  return Array.from(text.matchAll(/```ts\n(.*?)```/gs), ([, code]) => code);
}

test.each([true, false])("schemas work with strict: %p", (strict) => {
  const errors = typeCheck(
    {
      "schemas.ts": `
        import { createRPC, createRPCRequestHandler, type RPCSchema } from "rpc-anywhere";

        const requestHandler = createRPCRequestHandler({
          greet: ({ name }: { name: string }) => name,
        });
        type Inferred = RPCSchema<{ messages: { ping: string } }, typeof requestHandler>;
        type Explicit = RPCSchema<{
          requests: { add: { params: { a: number }; response: number } };
          messages: { pong: number };
        }>;
        type OnlyMessages = RPCSchema<{ messages: { ping: string } }>;

        const rpc1 = createRPC<Inferred, Explicit>({ requestHandler });
        rpc1.addMessageListener("pong", (payload) => payload.toFixed());
        rpc1.request.add({ a: 1 }).then((sum) => sum.toFixed());
        rpc1.proxy.send.ping("hello");

        const rpc2 = createRPC<Explicit, Inferred>({ requestHandler: { add: ({ a }) => a } });
        rpc2.addMessageListener("ping", (payload) => payload.trim());
        rpc2.request.greet({ name: "world" }).then((greeting) => greeting.trim());

        const rpc3 = createRPC<OnlyMessages>();
        rpc3.addMessageListener("ping", (payload) => payload.trim());
        // @ts-expect-error - There are no requests in the schema.
        rpc3.request;
      `,
    },
    { strict },
  );
  expect(errors).toEqual([]);
});

test("the README example has no type errors", async () => {
  const [iframe, parent] = await readCodeBlocks("README.md");
  const errors = typeCheck(
    {
      "iframe.ts": iframe,
      "parent.ts": parent,
      "globals.d.ts": `
        declare const blueButton: HTMLElement;
        declare function onUserLoggedIn(listener: (user: { name: string }) => void): void;
      `,
    },
    { strict: true },
  );
  expect(errors).toEqual([]);
});

test("the message port examples in the docs have no type errors", async () => {
  const calls = (await readCodeBlocks("docs/1-rpc.md"))
    .join("\n")
    .match(/createTransportFromMessagePort\([^)]*\)/g);
  expect(calls).toHaveLength(2);
  const errors = typeCheck(
    {
      "docs.ts": `
        import { createTransportFromMessagePort } from "rpc-anywhere";
        declare const iframe: HTMLIFrameElement;
        ${calls?.join(";\n")};
      `,
    },
    { strict: true },
  );
  expect(errors).toEqual([]);
});

test("the example of bridges in the docs has no type errors", async () => {
  const code = (await readCodeBlocks("docs/3-bridging-transports.md")).join("");
  const files = Array.from(
    code.matchAll(/^\/\/ (\S+\.ts)\n(.*?)(?=^\/\/ \S+\.ts\n|$(?![^]))/gms),
    ([, name, text]) => [
      name,
      `import {
        createRPC,
        createTransportBridge,
        createTransportFromMessagePort,
      } from "rpc-anywhere";
      ${text}`,
    ],
  );
  expect(files).toHaveLength(4);
  const errors = typeCheck(
    {
      ...Object.fromEntries(files),
      "globals.d.ts": `
        type ServerSchema = import("rpc-anywhere").RPCSchema;
        type IframeSchema = ServerSchema;
        type CreateTransport = (_: unknown) => import("rpc-anywhere").RPCTransport;
        declare const createTransportFromWebSocket: CreateTransport;
        declare const createTransportFromElectronIpcMain: CreateTransport;
        declare const createTransportFromElectronIpcRenderer: CreateTransport;
        declare const webSocket: unknown, ipcMain: unknown, ipcRenderer: unknown;
        declare const iframe: HTMLIFrameElement;
      `,
    },
    { strict: true },
  );
  expect(errors).toEqual([]);
});
