import { expect, test } from "bun:test";

import { createTransportBridge } from "../src/transport-bridge.ts";
import { type RPCTransportHandler } from "../src/types.ts";

function createMockTransport() {
  const handlers = new Set<RPCTransportHandler>();
  const sent: any[] = [];
  let lastHandler: RPCTransportHandler;
  return {
    sent,
    receive: (message: any) => handlers.forEach((handler) => handler(message)),
    send: (message: any) => void sent.push(message),
    registerHandler(handler: RPCTransportHandler) {
      lastHandler = handler;
      handlers.add(handler);
    },
    unregisterHandler: () => void handlers.delete(lastHandler),
  };
}

test("starting a bridge twice does not register its handlers twice", () => {
  const transportA = createMockTransport();
  const transportB = createMockTransport();
  const bridge = createTransportBridge(transportA, transportB);

  bridge.start();
  bridge.start();
  transportA.receive("to B");
  transportB.receive("to A");
  expect(transportB.sent).toEqual(["to B"]);
  expect(transportA.sent).toEqual(["to A"]);

  bridge.stop();
  transportA.receive("ignored");
  transportB.receive("ignored");
  expect(transportB.sent).toEqual(["to B"]);
  expect(transportA.sent).toEqual(["to A"]);

  bridge.start();
  transportA.receive("to B again");
  expect(transportB.sent).toEqual(["to B", "to B again"]);
});
