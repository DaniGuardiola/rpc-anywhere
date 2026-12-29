import { afterAll, beforeAll, expect, test } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const tsc = `${root}/node_modules/.bin/tsc`;

// a folder outside of the repo where the built package is installed
let consumer: string;
beforeAll(async () => {
  consumer = await mkdtemp(join(tmpdir(), "rpc-anywhere-"));
  const installed = `${consumer}/node_modules/rpc-anywhere`;
  await cp(`${root}/package.json`, `${installed}/package.json`);
  await Bun.$`${tsc} -p ${root}/tsconfig.build.json --outDir ${installed}/dist`;
});
afterAll(() => rm(consumer, { recursive: true }));

/**
 * Type checks files in a project that depends on this package, and returns the
 * errors.
 */
async function typeCheck(
  sources: Record<string, string>,
  compilerOptions: Record<string, unknown> = {},
) {
  const project = await mkdtemp(`${consumer}/project-`);
  const files = {
    ...sources,
    "package.json": JSON.stringify({ type: "module" }),
    "tsconfig.json": JSON.stringify({
      compilerOptions: {
        module: "nodenext",
        target: "esnext",
        noEmit: true,
        types: [],
        ...compilerOptions,
      },
    }),
  };
  for (const [name, text] of Object.entries(files))
    await Bun.write(`${project}/${name}`, text);
  return await Bun.$`${tsc} -p ${project} --pretty false`.nothrow().text();
}

async function readCodeBlocks(path: string) {
  const text = await Bun.file(`${root}/${path}`).text();
  return Array.from(text.matchAll(/```ts\n(.*?)```/gs), ([, code]) => code!);
}

/** The examples in the README, which start with a comment with their name. */
async function readReadmeExamples() {
  const blocks = await readCodeBlocks("README.md");
  return Object.fromEntries(
    blocks.map((code) => [/^\/\/ (\S+)\n/.exec(code)![1]!, code]),
  );
}

test.each([true, false])("schemas work with strict: %p", async (strict) => {
  const errors = await typeCheck(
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
  expect(errors).toBe("");
});

test("no browser types are added to projects that don't have them", async () => {
  const errors = await typeCheck(
    {
      "server.ts": `
        import {
          createRPC,
          createTransportFromMessagePort,
          type RPCMessageReceiver,
          type RPCMessageSender,
          type RPCSchema,
        } from "rpc-anywhere";

        declare const port: RPCMessageReceiver & RPCMessageSender;
        createRPC<RPCSchema<{ requests: { hi: void } }>>({
          transport: createTransportFromMessagePort(port, {
            filter: (event) => event.data !== null,
          }),
        }).request.hi();

        // @ts-expect-error
        type NoWindow = Window;
        // @ts-expect-error
        type NoWorker = Worker;
        // @ts-expect-error
        type NoMessagePort = MessagePort;
        // @ts-expect-error
        type NoServiceWorker = ServiceWorkerGlobalScope;
        // @ts-expect-error
        document;
        // @ts-expect-error
        self;
        // @ts-expect-error
        importScripts;
      `,
    },
    { lib: ["esnext"] },
  );
  expect(errors).toBe("");
});

test("transports accept browser objects", async () => {
  const errors = await typeCheck(
    {
      "browser.ts": `
        import {
          createIframeTransport,
          createTransportFromBroadcastChannel,
          createTransportFromMessagePort,
          createWorkerTransport,
        } from "rpc-anywhere";

        const worker = new Worker("worker.js");
        const channel = new BroadcastChannel("channel");
        createWorkerTransport(worker, { filter: ({ data }) => data.ok });
        createTransportFromBroadcastChannel(channel);
        createTransportFromMessagePort(worker);
        createTransportFromMessagePort(channel);
        createTransportFromMessagePort(new MessageChannel().port1);
        createTransportFromMessagePort(window, {
          remotePort: window.parent,
          filter: (event) =>
            event.origin === "https://example.com" && event.source === window.parent,
        });
        createTransportFromMessagePort(window, {
          filter: (event: MessageEvent<string>) => event.isTrusted,
        });
        createTransportFromMessagePort(navigator.serviceWorker, {
          remotePort: navigator.serviceWorker.controller!,
        });
        // @ts-expect-error - It can't send messages. Its contentWindow can.
        createTransportFromMessagePort(document.createElement("iframe"));
        // @ts-expect-error - It can't send messages without a remotePort.
        createTransportFromMessagePort(navigator.serviceWorker);
        createIframeTransport(document.createElement("iframe"));
        // @ts-expect-error - It isn't an iframe.
        createIframeTransport(document.createElement("div"));
      `,
    },
    { lib: ["esnext", "dom"] },
  );
  expect(errors).toBe("");
});

test("transports accept objects from a service worker", async () => {
  const errors = await typeCheck(
    {
      "service-worker.ts": `
        import {
          createTransportFromMessagePort,
          createWorkerParentTransport,
        } from "rpc-anywhere";

        declare const client: Client;
        createTransportFromMessagePort(self, { remotePort: client });
        createWorkerParentTransport();
      `,
    },
    { lib: ["esnext", "webworker"] },
  );
  expect(errors).toBe("");
});

test("the README examples have no type errors", async () => {
  const examples = await readReadmeExamples();
  expect(Object.keys(examples)).toEqual([
    "worker.ts",
    "main.ts",
    "iframe.ts",
    "parent.ts",
  ]);
  const errors = await typeCheck(examples, {
    allowImportingTsExtensions: true,
  });
  expect(errors).toBe("");
});

test("the first README example works", async () => {
  const project = await mkdtemp(`${consumer}/project-`);
  const examples = await readReadmeExamples();
  for (const name of ["worker.ts", "main.ts"])
    await Bun.write(`${project}/${name}`, examples[name]!);
  const main = Bun.spawn([process.execPath, "main.ts"], { cwd: project });
  const { value } = await main.stdout.getReader().read();
  main.kill(); // the worker keeps it running
  expect(new TextDecoder().decode(value)).toBe("4\n");
});

test("the examples in the docs have no type errors", async () => {
  const docs = await Array.fromAsync(new Bun.Glob("docs/*.md").scan(root));
  const blocks = (await Promise.all(docs.map(readCodeBlocks))).flat();
  // the others are not complete
  const examples = blocks.filter((code) => code.includes('"rpc-anywhere"'));
  expect(examples.length).toBeGreaterThan(8);
  const schemas = [
    "",
    "Local",
    "Remote",
    "Parent",
    "Iframe",
    "Page",
    "Script",
    "Worker",
  ];
  const errors = await typeCheck({
    ...Object.fromEntries(
      examples.map((code, index) => [`example-${index}.ts`, code]),
    ),
    "globals.d.ts": `
      type Example = import("rpc-anywhere").RPCSchema<{
        requests: { hi: void };
        messages: { hello: void };
      }>;
      ${schemas.map((name) => `type ${name}Schema = Example;`).join("\n")}
      type Port = import("rpc-anywhere").RPCBrowserRuntimePort;
      declare const browser: {
        runtime: {
          connect(info: { name: string }): Port;
          onConnect: { addListener(listener: (port: Port) => void): void };
        };
      };
    `,
  });
  expect(errors).toBe("");
});
