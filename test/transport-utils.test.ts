import { expect, test } from "bun:test";
import {
  rpcTransportMessageIn,
  rpcTransportMessageOut,
} from "../src/transport-utils.ts";

test("messages without a transport ID are ignored if there is one", () => {
  for (const message of [null, undefined, "text", {}])
    expect(rpcTransportMessageIn(message, { transportId: "id" })).toEqual([
      true,
    ]);
});

test("transport IDs and filters work together", () => {
  const messageIn = (transportId: string, filterResult: boolean) =>
    rpcTransportMessageIn(rpcTransportMessageOut("hi", { transportId }), {
      transportId: "id",
      filter: () => filterResult,
    });
  expect(messageIn("id", true)).toEqual([false, "hi"]);
  expect(messageIn("id", false)).toEqual([true]);
  expect(messageIn("other", true)).toEqual([true]);
});
