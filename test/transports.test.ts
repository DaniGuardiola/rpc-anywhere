import { expect, test } from "bun:test";
import {
  createRPC,
  createTransportBridge,
  createTransportFromBroadcastChannel,
  createTransportFromBrowserRuntimePort,
  createTransportFromMessagePort,
  createWorkerTransport,
  type RPCBrowserRuntimePort,
  type RPCSchema,
  type RPCTransport,
} from "../src/index.ts";
import type { WorkerSchema } from "./worker.ts";

type Schema = RPCSchema<{
  requests: { greet: { params: string; response: string } };
  messages: { hello: string };
}>;

type TransportPair = [a: RPCTransport, b: RPCTransport, close: () => void];

function connectMessagePorts(transportId?: string): TransportPair {
  const options = transportId ? { transportId } : {};
  const { port1, port2 } = new MessageChannel();
  return [
    createTransportFromMessagePort(port1, options),
    createTransportFromMessagePort(port2, options),
    () => port1.close(),
  ];
}

function connectBroadcastChannels(): TransportPair {
  const channelA = new BroadcastChannel("test");
  const channelB = new BroadcastChannel("test");
  return [
    createTransportFromBroadcastChannel(channelA),
    createTransportFromBroadcastChannel(channelB),
    () => {
      channelA.close();
      channelB.close();
    },
  ];
}

function connectBridge(): TransportPair {
  const [a, bridgeA, closePorts] = connectMessagePorts();
  const [bridgeB, b, closeChannels] = connectBroadcastChannels();
  const bridge = createTransportBridge(bridgeA, bridgeB);
  bridge.start();
  return [
    a,
    b,
    () => {
      bridge.stop();
      closePorts();
      closeChannels();
    },
  ];
}

// there are no extension ports outside of a browser, so these imitate them
function createBrowserRuntimePorts() {
  type Listener = (message: any, port: RPCBrowserRuntimePort) => void;
  const createPort = (listeners: Set<Listener>, remote: Set<Listener>) => {
    const port: RPCBrowserRuntimePort = {
      name: "test",
      postMessage: (message) =>
        queueMicrotask(() =>
          remote.forEach((listener) => listener(message, port)),
        ),
      onMessage: {
        addListener: (listener) => listeners.add(listener),
        removeListener: (listener) => listeners.delete(listener),
      },
    };
    return port;
  };
  const listenersA = new Set<Listener>();
  const listenersB = new Set<Listener>();
  return [
    createPort(listenersA, listenersB),
    createPort(listenersB, listenersA),
  ] as const;
}

function connectBrowserRuntimePorts(): TransportPair {
  const [portA, portB] = createBrowserRuntimePorts();
  const filter = (_message: unknown, port: RPCBrowserRuntimePort) =>
    port.name === "test";
  return [
    createTransportFromBrowserRuntimePort(portA, { filter }),
    createTransportFromBrowserRuntimePort(portB, { filter }),
    () => {},
  ];
}

test.each([
  ["message ports", () => connectMessagePorts()],
  ["message ports with an ID", () => connectMessagePorts("id")],
  ["broadcast channels", connectBroadcastChannels],
  ["a bridge", connectBridge],
  ["browser runtime ports", connectBrowserRuntimePorts],
])("requests and messages work through %s", async (_name, connect) => {
  const [transportA, transportB, close] = connect();
  const createEnd = (transport: RPCTransport, name: string) => {
    const received: string[] = [];
    const rpc = createRPC<Schema>({
      transport,
      requestHandler: { greet: (greeting) => `${greeting}, ${name}` },
    });
    rpc.addMessageListener("hello", (payload) => received.push(payload));
    return { rpc, received };
  };
  const a = createEnd(transportA, "A");
  const b = createEnd(transportB, "B");

  a.rpc.send.hello("from A");
  b.rpc.send.hello("from B");
  expect(await a.rpc.request.greet("Hi")).toBe("Hi, B");
  expect(await b.rpc.request.greet("Hi")).toBe("Hi, A");
  expect(a.received).toEqual(["from B"]);
  expect(b.received).toEqual(["from A"]);

  a.rpc.setTransport({ send: () => {} });
  b.rpc.send.hello("after replacing the transport");
  await Bun.sleep(10);
  expect(a.received).toEqual(["from B"]);
  close();
});

test("the options object can be reused for another transport", async () => {
  const { port1, port2 } = new MessageChannel();
  const [portA, portB] = createBrowserRuntimePorts();
  type Options = { transportId: string };
  for (const [createLocal, createRemote] of [
    [
      (options: Options) => createTransportFromMessagePort(port1, options),
      (options: Options) => createTransportFromMessagePort(port2, options),
    ],
    [
      (options: Options) =>
        createTransportFromBrowserRuntimePort(portA, options),
      (options: Options) =>
        createTransportFromBrowserRuntimePort(portB, options),
    ],
  ] as const) {
    const options = { transportId: "A" };
    const localA = createLocal(options);
    options.transportId = "B";
    const localB = createLocal(options);

    const received: string[] = [];
    localA.registerHandler?.((message) => received.push(`A got ${message}`));
    localB.registerHandler?.((message) => received.push(`B got ${message}`));
    const remoteA = createRemote({ transportId: "A" });
    const remoteB = createRemote({ transportId: "B" });
    remoteA.registerHandler?.((message) => received.push(message));
    remoteA.send?.("a");
    remoteB.send?.("b");
    localA.send?.("from A");
    await Bun.sleep(10);
    expect(received.sort()).toEqual(["A got a", "B got b", "from A"]);
  }
  port1.close();
});

test("requests and messages work with a worker", async () => {
  const worker = new Worker(new URL("./worker.ts", import.meta.url).href);
  const rpc = createRPC<RPCSchema, WorkerSchema>({
    transport: createWorkerTransport(worker, { transportId: "worker" }),
  });
  await new Promise<void>((resolve) =>
    rpc.addMessageListener("ready", () => resolve()),
  );
  expect(await rpc.request.add({ a: 1, b: 2 })).toBe(3);
  worker.terminate();
});
