import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";

import { createRPC } from "../create-rpc.js";
import {
  createIframeParentTransport,
  createIframeTransport,
} from "../transports/iframe.js";
import { type RPCSchema } from "../types.js";
import { delay } from "./utils.js";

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

test("connects to a cross-origin iframe that is still loading", async () => {
  const iframe = createMockIframe();
  const transport = createIframeTransport(iframe, { transportId: "slow" });
  const childTransport = createIframeParentTransport({ transportId: "slow" });
  iframe.dispatchEvent(new Event("load"));
  await transport;
  await childTransport;
});

test("connects to a same-origin iframe that has already loaded", async () => {
  await connect(
    createMockIframe({ URL: "https://example.com/", readyState: "complete" }),
    "loaded same-origin",
  );
});

test("sends nothing more to the iframe once it is connected", async () => {
  const iframe = createMockIframe();
  await connect(iframe, "connected");
  const postMessage = spyOn(iframe.contentWindow!, "postMessage");
  iframe.dispatchEvent(new Event("load"));
  expect(postMessage).not.toHaveBeenCalled();
});

test.each([
  ["about:blank", "complete"],
  ["https://example.com/", "loading"],
] as const)(
  "waits for a same-origin iframe to load (%s, %s)",
  async (URL, readyState) => {
    const iframe = createMockIframe({ URL, readyState });
    let connected = false;
    const connection = connect(iframe, `${URL} ${readyState}`).then(
      () => (connected = true),
    );
    await delay(100);
    expect(connected).toBe(false);
    iframe.dispatchEvent(new Event("load"));
    await connection;
  },
);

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
    const startedPorts = () => new Set(start.mock.contexts).size;
    expect(startedPorts()).toBe(1); // the parent's port
    createRPC<Schema>({ transport: childTransport });
    expect(startedPorts()).toBe(2);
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

test("the filter gets the original event of messages that arrive early", async () => {
  const trusted: boolean[] = [];
  const childTransport = createIframeParentTransport();
  const transport = await createIframeTransport(createMockIframe(), {
    filter({ isTrusted }) {
      trusted.push(isTrusted);
      return true;
    },
  });
  const { send } = await childTransport;
  send?.("early");
  await delay(50);
  const received: string[] = [];
  transport.registerHandler?.((message) => received.push(message));
  send?.("late");
  await delay(50);
  expect(received).toEqual(["early", "late"]);
  expect(trusted).toEqual([true, true]);
});
