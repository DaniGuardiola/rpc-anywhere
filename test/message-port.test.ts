import { expect, mock, spyOn, test } from "bun:test";

import { createRPC } from "../src/create-rpc.ts";
import { createTransportFromMessagePort } from "../src/transports/message-port.ts";
import { type RPCSchema } from "../src/types.ts";

type Schema = RPCSchema<{ requests: { hi: { response: string } } }>;

test("ports are started when the handler is registered", () => {
  const { port1 } = new MessageChannel();
  // unlike browsers, Bun also starts ports in `addEventListener`
  const start = spyOn(port1, "start");
  const transport = createTransportFromMessagePort(port1);
  expect(start).not.toHaveBeenCalled();
  transport.registerHandler?.(() => {});
  expect(start).toHaveBeenCalledTimes(1);
  port1.close();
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
