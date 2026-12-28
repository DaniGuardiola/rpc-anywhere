import { runInNewContext } from "node:vm";

import { expect, spyOn, test } from "bun:test";

import { createRPC } from "../src/create-rpc.ts";
import { createTransportFromMessagePort } from "../src/transports/message-port.ts";
import {
  type RPCMessageHandlerFn,
  type RPCTransportHandler,
  type WildcardRPCMessageHandlerFn,
} from "../src/types.ts";
import {
  createTestRPCs,
  DEFAULT_MAX_TIME,
  delay,
  type Schema1,
  type Schema2,
  TIMEOUT_ACCEPTABLE_MARGIN,
} from "./utils.ts";

test("request() returns the right values", async () => {
  const { rpc1, rpc2 } = createTestRPCs();
  const response1 = await rpc1.request("method2", { b: "hello" });
  expect(response1).toBe("hello");
  const response2 = await rpc2.request("method1", { a: 1234 });
  expect(response2).toBe(1234);
});

test("request as proxy returns the right values", async () => {
  const { rpc1, rpc2 } = createTestRPCs();
  const response1 = await rpc1.request.method2({ b: "hello" });
  expect(response1).toBe("hello");
  const response2 = await rpc2.request.method1({ a: 1234 });
  expect(response2).toBe(1234);
});

test("requestProxy returns the right values", async () => {
  const { rpc1, rpc2 } = createTestRPCs();
  const response1 = await rpc1.requestProxy.method2({ b: "hello" });
  expect(response1).toBe("hello");
  const response2 = await rpc2.requestProxy.method1({ a: 1234 });
  expect(response2).toBe(1234);
});

test("request() rejects with the message of a non-local failure", async () => {
  const { rpc1, rpc2 } = createTestRPCs();
  for (const [failure, message] of [
    ["nope", "nope"],
    [runInNewContext('new Error("other realm")'), "other realm"],
    [null, "null"],
    [Object.create(null), "Unknown error"],
  ] as const) {
    rpc2.setRequestHandler(() => {
      throw failure;
    });
    await expect(rpc1.request("method2", { b: "hello" })).rejects.toThrow(
      message,
    );
  }
});

test("request() rejects when the response can't be sent", async () => {
  const { port1, port2 } = new MessageChannel();
  const { rpc1, rpc2 } = createTestRPCs();
  rpc1.setTransport(createTransportFromMessagePort(port1));
  rpc2.setTransport(createTransportFromMessagePort(port2));
  rpc2.setRequestHandler(() => () => "functions can't be cloned");
  await expect(rpc1.request("method2", { b: "hello" })).rejects.toThrow(
    /clone/i,
  );
  port1.close();
});

test("settled requests are released", async () => {
  const set = spyOn(Map.prototype, "set");
  try {
    const { rpc1, rpc2 } = createTestRPCs();
    await rpc1.request("method2", { b: "hello" });
    rpc2.setRequestHandler(() => {
      throw new Error("nope");
    });
    await rpc1.request("method2", { b: "hello" }).catch(() => {});
    const rpc3 = createRPC<Schema2>({
      transport: { send() {} },
      maxRequestTime: 1,
    });
    await rpc3.request("timesOut").catch(() => {});

    const maps = [...new Set(set.mock.contexts as Map<unknown, unknown>[])];
    expect(maps.map((map) => map.size)).toEqual([0, 0, 0, 0]);
  } finally {
    set.mockRestore();
  }
});

test("request() times out for methods that take too long", async () => {
  const { rpc1 } = createTestRPCs();
  const initialTime = Date.now();
  let errorMessage = "<no error>";
  try {
    await rpc1.request("timesOut");
  } catch (error) {
    if (!(error instanceof Error)) return expect().fail("unknown error type");
    errorMessage = error.message;
  }
  const totalTime = Date.now() - initialTime;
  expect(errorMessage).toContain("timed out");
  expect(totalTime).toBeGreaterThanOrEqual(
    DEFAULT_MAX_TIME - TIMEOUT_ACCEPTABLE_MARGIN,
  );
  expect(totalTime).toBeLessThanOrEqual(
    DEFAULT_MAX_TIME + TIMEOUT_ACCEPTABLE_MARGIN,
  );
});

test("requestProxy times out for methods that take too long", async () => {
  const { rpc1 } = createTestRPCs();
  const initialTime = Date.now();
  let errorMessage = "<no error>";
  try {
    await rpc1.requestProxy.timesOut();
  } catch (error) {
    if (!(error instanceof Error)) return expect().fail("unknown error type");
    errorMessage = error.message;
  }
  const totalTime = Date.now() - initialTime;
  expect(errorMessage).toContain("timed out");
  expect(totalTime).toBeGreaterThanOrEqual(
    DEFAULT_MAX_TIME - TIMEOUT_ACCEPTABLE_MARGIN,
  );
  expect(totalTime).toBeLessThanOrEqual(
    DEFAULT_MAX_TIME + TIMEOUT_ACCEPTABLE_MARGIN,
  );
});

test("messages are sent and received correctly", async () => {
  const { rpc1, rpc2 } = createTestRPCs();
  let received1 = 0;
  let received2 = 0;
  const listener: RPCMessageHandlerFn<Schema2["messages"], "message2"> = (
    payload,
  ) => {
    expect(payload).toBe("second");
    received2++;
  };
  rpc1.addMessageListener("message2", listener);
  rpc2.addMessageListener("message1", (payload) => {
    expect(payload).toBe("first");
    received1++;
  });

  rpc1.send("message1", "first");
  rpc2.send("message2", "second");
  rpc2.send("ignored", "forever-alone");
  await delay(100);
  expect(received1).toBe(1);
  expect(received2).toBe(1);

  rpc1.removeMessageListener("message2", listener);
  rpc1.send("message1", "first");
  rpc2.send("message2", "second");
  rpc2.send("ignored", "forever-alone");
  await delay(100);
  expect(received1).toBe(2);
  expect(received2).toBe(1);

  rpc1.addMessageListener("message2", listener);
  rpc1.send("message1", "first");
  rpc2.send("message2", "second");
  rpc2.send("ignored", "forever-alone");
  await delay(100);
  expect(received1).toBe(3);
  expect(received2).toBe(2);
});

test("send as proxy sends messages correctly", async () => {
  const { rpc1, rpc2 } = createTestRPCs();
  let received1 = 0;
  let received2 = 0;
  const listener: RPCMessageHandlerFn<Schema2["messages"], "message2"> = (
    payload,
  ) => {
    expect(payload).toBe("second");
    received2++;
  };
  rpc1.addMessageListener("message2", listener);
  rpc2.addMessageListener("message1", (payload) => {
    expect(payload).toBe("first");
    received1++;
  });

  rpc1.send.message1("first");
  rpc2.send.message2("second");
  rpc2.send.ignored("forever-alone");
  await delay(100);
  expect(received1).toBe(1);
  expect(received2).toBe(1);

  rpc1.removeMessageListener("message2", listener);
  rpc1.send.message1("first");
  rpc2.send.message2("second");
  rpc2.send.ignored("forever-alone");
  await delay(100);
  expect(received1).toBe(2);
  expect(received2).toBe(1);

  rpc1.addMessageListener("message2", listener);
  rpc1.send.message1("first");
  rpc2.send.message2("second");
  rpc2.send.ignored("forever-alone");
  await delay(100);
  expect(received1).toBe(3);
  expect(received2).toBe(2);
});

test("sendProxy sends messages correctly", async () => {
  const { rpc1, rpc2 } = createTestRPCs();
  let received1 = 0;
  let received2 = 0;
  const listener: RPCMessageHandlerFn<Schema2["messages"], "message2"> = (
    payload,
  ) => {
    expect(payload).toBe("second");
    received2++;
  };
  rpc1.addMessageListener("message2", listener);
  rpc2.addMessageListener("message1", (payload) => {
    expect(payload).toBe("first");
    received1++;
  });

  rpc1.sendProxy.message1("first");
  rpc2.sendProxy.message2("second");
  rpc2.sendProxy.ignored("forever-alone");
  await delay(100);
  expect(received1).toBe(1);
  expect(received2).toBe(1);

  rpc1.removeMessageListener("message2", listener);
  rpc1.sendProxy.message1("first");
  rpc2.sendProxy.message2("second");
  rpc2.sendProxy.ignored("forever-alone");
  await delay(100);
  expect(received1).toBe(2);
  expect(received2).toBe(1);

  rpc1.addMessageListener("message2", listener);
  rpc1.sendProxy.message1("first");
  rpc2.sendProxy.message2("second");
  rpc2.sendProxy.ignored("forever-alone");
  await delay(100);
  expect(received1).toBe(3);
  expect(received2).toBe(2);
});

test("wildcard message handler works", async () => {
  const { rpc1, rpc2 } = createTestRPCs();
  let receivedCount = 0;
  let lastNameReceived = "<no name>";
  let lastPayloadReceived = "<no payload>";
  const listener: WildcardRPCMessageHandlerFn<Schema2["messages"]> = (
    messageName,
    payload,
  ) => {
    receivedCount++;
    lastNameReceived = messageName;
    lastPayloadReceived = payload;
  };

  rpc1.addMessageListener("*", listener);
  rpc2.send("message2", "second");
  await delay(100);
  expect(receivedCount).toBe(1);
  expect(lastNameReceived).toBe("message2");
  expect(lastPayloadReceived).toBe("second");

  rpc1.removeMessageListener("*", listener);
  rpc2.send("message3", "third");
  await delay(100);
  expect(receivedCount).toBe(1);
  expect(lastNameReceived).toBe("message2");
  expect(lastPayloadReceived).toBe("second");

  rpc1.addMessageListener("*", listener);
  rpc2.send("message3", "third");
  await delay(100);
  expect(receivedCount).toBe(2);
  expect(lastNameReceived).toBe("message3");
  expect(lastPayloadReceived).toBe("third");
});

test("a listener that throws doesn't stop the others", async () => {
  // in another process because `bun test` fails when there are unhandled errors
  const script = `
    import { createTestRPCs } from "./utils.ts";
    process.on("unhandledRejection", (error) => console.log(error.message));
    const { rpc1, rpc2 } = createTestRPCs();
    rpc1.addMessageListener("*", () => { throw new Error("error 1"); });
    rpc1.addMessageListener("message2", () => { throw new Error("error 2"); });
    rpc1.addMessageListener("message2", (payload) => console.log(payload));
    rpc2.send.message2("second");
  `;
  const output = await Bun.$`${process.execPath} -e ${script}`
    .cwd(import.meta.dir)
    .text();
  expect(output).toBe("second\nerror 1\nerror 2\n");
});

test("proxy object works for requests and messages", async () => {
  const { rpc1, rpc2 } = createTestRPCs();

  const response1 = await rpc1.proxy.request.method2({ b: "hello" });
  expect(response1).toBe("hello");
  const response2 = await rpc2.proxy.request.method1({ a: 1234 });
  expect(response2).toBe(1234);

  let received1 = 0;
  let received2 = 0;
  const listener: RPCMessageHandlerFn<Schema2["messages"], "message2"> = (
    payload,
  ) => {
    expect(payload).toBe("second");
    received2++;
  };
  rpc1.addMessageListener("message2", listener);
  rpc2.addMessageListener("message1", (payload) => {
    expect(payload).toBe("first");
    received1++;
  });

  rpc1.proxy.send.message1("first");
  rpc2.proxy.send.message2("second");
  rpc2.proxy.send.ignored("forever-alone");
  await delay(100);
  expect(received1).toBe(1);
  expect(received2).toBe(1);

  rpc1.removeMessageListener("message2", listener);
  rpc1.proxy.send.message1("first");
  rpc2.proxy.send.message2("second");
  rpc2.proxy.send.ignored("forever-alone");
  await delay(100);
  expect(received1).toBe(2);
  expect(received2).toBe(1);

  rpc1.addMessageListener("message2", listener);
  rpc1.proxy.send.message1("first");
  rpc2.proxy.send.message2("second");
  rpc2.proxy.send.ignored("forever-alone");
  await delay(100);
  expect(received1).toBe(3);
  expect(received2).toBe(2);
});

test("a request can have its own maxRequestTime", async () => {
  const slowRequest = (
    options: { maxRequestTime?: number },
    requestOptions?: { maxRequestTime?: number },
  ) => {
    const { port1, port2 } = new MessageChannel();
    createRPC<Schema2>({
      transport: createTransportFromMessagePort(port1),
      requestHandler: { method2: ({ b }) => delay(50).then(() => b) },
    });
    return createRPC<Schema2>({
      transport: createTransportFromMessagePort(port2),
      ...options,
    }).request("method2", { b: "hello" }, requestOptions);
  };
  const timedOut = "timed out";
  await expect(slowRequest({ maxRequestTime: 10 })).rejects.toThrow(timedOut);
  await expect(slowRequest({}, { maxRequestTime: 10 })).rejects.toThrow(
    timedOut,
  );
  for (const maxRequestTime of [500, Infinity])
    expect(await slowRequest({ maxRequestTime: 10 }, { maxRequestTime })).toBe(
      "hello",
    );
});

test("maxRequestTime can be longer than what setTimeout supports", async () => {
  const maxTimeout = 2 ** 31 - 1;
  const delays: number[] = [];
  let runTimeout = () => {};
  const setTimeout = spyOn(globalThis, "setTimeout").mockImplementation(((
    callback: () => void,
    ms: number,
  ) => {
    delays.push(ms);
    runTimeout = callback;
  }) as unknown as typeof globalThis.setTimeout);
  try {
    const request = createRPC<Schema2>({
      transport: { send() {} },
      maxRequestTime: maxTimeout * 2 + 5,
    }).request.timesOut();
    runTimeout();
    runTimeout();
    expect(delays).toEqual([maxTimeout, maxTimeout, 5]);
    runTimeout();
    await expect(request).rejects.toThrow("timed out");
  } finally {
    setTimeout.mockRestore();
  }
});

test("proxies can be returned from async functions", async () => {
  const { rpc1 } = createTestRPCs();
  expect(await Promise.resolve(rpc1.request)).toBe(rpc1.request);
  expect(await Promise.resolve(rpc1.send)).toBe(rpc1.send);
});

test("requests can't call what every object inherits", async () => {
  const { rpc1, rpc2 } = createTestRPCs();
  const request = rpc1.request as (method: string) => Promise<unknown>;
  for (const method of ["toString", "constructor", "__proto__"]) {
    rpc2.setRequestHandler({});
    await expect(request(method)).rejects.toThrow("has no handler");
    rpc2.setRequestHandler({ _: () => "fallback" });
    expect(await request(method)).toBe("fallback");
  }

  rpc2.setRequestHandler({ toString: () => "own" } as object);
  expect(await request("toString")).toBe("own");

  class Handler {
    method2() {
      return "from a class";
    }
  }
  rpc2.setRequestHandler(new Handler());
  expect(await request("method2")).toBe("from a class");
});

test("messages that were not sent by an RPC are ignored", async () => {
  let handler: RPCTransportHandler | undefined;
  const received: unknown[] = [];
  const rpc = createRPC<Schema1, Schema2>({
    transport: {
      send() {},
      registerHandler: (newHandler) => (handler = newHandler),
    },
    _debugHooks: { onReceive: (packet) => received.push(packet) },
  });
  rpc.addMessageListener("*", (name) => received.push(name));
  const request = rpc.request.method2({ b: "hello" });

  for (const message of [
    null,
    undefined,
    "text",
    {},
    { type: "message" },
    { type: "other", id: 1 },
    { type: "request", id: 1 },
    { type: "response", id: 1, result: "from something else" },
    { type: "response", id: "1", success: true },
  ])
    await Promise.resolve(handler?.(message));
  expect(received).toEqual([]);

  handler?.({ type: "response", id: 1, success: true, payload: "hello" });
  expect(await request).toBe("hello");
});
