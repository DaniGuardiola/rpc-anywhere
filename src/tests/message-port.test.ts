import { expect, mock, spyOn, test } from "bun:test";

import { createRPC } from "../create-rpc.js";
import { createTransportFromMessagePort } from "../transports/message-port.js";
import { type RPCSchema } from "../types.js";

type Schema = RPCSchema<{ requests: { hi: { response: string } } }>;

test.each(["this", "another"])("ports from %s window are started", (from) => {
  // unlike browsers, Bun also starts ports in `addEventListener`
  const start = spyOn(MessagePort.prototype, "start");
  try {
    const { port1 } = new MessageChannel();
    if (from === "another")
      Object.setPrototypeOf(port1, Object.create(EventTarget.prototype));
    const transport = createTransportFromMessagePort(port1);
    expect(start).not.toHaveBeenCalled();
    transport.registerHandler?.(() => {});
    expect(start).toHaveBeenCalledTimes(1);
    MessagePort.prototype.close.call(port1);
  } finally {
    start.mockRestore();
  }
});

test("an unrelated `start` function is not called", () => {
  const start = mock(() => {});
  const fakeWindow = Object.assign(new EventTarget(), { start });
  createTransportFromMessagePort(
    fakeWindow as unknown as Window,
  ).registerHandler?.(() => {});
  expect(start).not.toHaveBeenCalled();
});

test.each([0, "", 1, "id"])("transportId %p works", async (transportId) => {
  const { port1, port2 } = new MessageChannel();
  createRPC<Schema>({
    transport: createTransportFromMessagePort(port1, { transportId }),
    requestHandler: { hi: () => "hi" },
  });
  const client = createRPC<Schema>({
    transport: createTransportFromMessagePort(port2, { transportId }),
    maxRequestTime: 200,
  });
  expect(await client.request("hi")).toBe("hi");
  port1.close();
});
