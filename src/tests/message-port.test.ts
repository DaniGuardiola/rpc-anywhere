import { expect, mock, spyOn, test } from "bun:test";

import { createTransportFromMessagePort } from "../transports/message-port.js";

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
