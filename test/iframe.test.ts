import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";

import { createRPC } from "../src/create-rpc.ts";
import {
  createIframeParentTransport,
  createIframeTransport,
} from "../src/transports/iframe.ts";
import { type RPCSchema } from "../src/types.ts";
import { delay } from "./utils.ts";

type Schema = RPCSchema<{
  requests: { hi: { response: string } };
  messages: { hello: string };
}>;

const originalWindow = globalThis.window;
beforeAll(() => {
  globalThis.window = new EventTarget() as typeof window;
});
afterAll(() => {
  globalThis.window = originalWindow;
});

/**
 * An iframe whose content is the `window` of these tests. It is cross-origin
 * unless it has a `contentDocument`.
 */
function createMockIframe(contentDocument: Partial<Document> | null = null) {
  return Object.assign(new EventTarget(), {
    contentDocument,
    contentWindow: {
      get location() {
        throw new DOMException("Blocked a frame", "SecurityError");
      },
      postMessage(data: any, targetOrigin: string, ports: MessagePort[]) {
        if (targetOrigin === "invalid")
          throw new DOMException("Invalid target origin", "SyntaxError");
        window.dispatchEvent(new MessageEvent("message", { data, ports }));
      },
    },
  }) as unknown as HTMLIFrameElement;
}

async function connect(iframe: HTMLIFrameElement, transportId: string) {
  const childTransport = createIframeParentTransport({ transportId });
  const transport = await createIframeTransport(iframe, { transportId });
  return [transport, await childTransport] as const;
}

test("connects to a cross-origin iframe that has already loaded", async () => {
  const childTransport = createIframeParentTransport({ transportId: "loaded" });
  const transport = await createIframeTransport(createMockIframe(), {
    transportId: "loaded",
  });
  createRPC<Schema>({
    transport: await childTransport,
    requestHandler: { hi: () => "hi" },
  });
  expect(await createRPC<Schema>({ transport }).request("hi")).toBe("hi");
});

test("connects to an iframe that starts listening late", async () => {
  const transport = createIframeTransport(createMockIframe(), {
    transportId: "late",
  });
  await delay(100);
  await createIframeParentTransport({ transportId: "late" });
  await transport;
});

test("waits for a same-origin iframe to load", async () => {
  const contentDocument = {
    URL: "about:blank",
    readyState: "complete" as const,
  };
  const iframe = createMockIframe(contentDocument);
  let connected = false;
  const connection = connect(iframe, "loading").then(() => (connected = true));
  await delay(100);
  expect(connected).toBe(false);
  contentDocument.URL = "https://example.com/";
  iframe.dispatchEvent(new Event("load"));
  await connection;
});

test("rejects when the target origin is invalid", async () => {
  await expect(
    createIframeTransport(createMockIframe(), { targetOrigin: "invalid" }),
  ).rejects.toThrow("Invalid target origin");
});

test("the iframe's port is not started before its RPC is created", async () => {
  // Bun keeps the messages of a started port until there is a listener, but
  // browsers drop them
  const start = spyOn(MessagePort.prototype, "start");
  try {
    const [, childTransport] = await connect(createMockIframe(), "slow-child");
    expect(start).toHaveBeenCalledTimes(1); // the parent's port
    createRPC<Schema>({ transport: childTransport });
    expect(start).toHaveBeenCalledTimes(2);
  } finally {
    start.mockRestore();
  }
});

test("keeps what the iframe sends before the parent creates its RPC", async () => {
  const [transport, childTransport] = await connect(
    createMockIframe(),
    "slow-parent",
  );
  const child = createRPC<Schema>({ transport: childTransport });
  child.send("hello", "first");
  child.send("hello", "second");
  const response = child.request("hi");
  await delay(50);
  const received: string[] = [];
  createRPC<Schema>({
    transport,
    requestHandler: { hi: () => "hi" },
  }).addMessageListener("hello", (payload) => received.push(payload));
  expect(await response).toBe("hi");
  child.send("hello", "third");
  await delay(50);
  expect(received).toEqual(["first", "second", "third"]);
});
