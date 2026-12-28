import { expect, test } from "bun:test";
import { rpcTransportMessageIn } from "../src/transport-utils.ts";

test("messages without a transport ID are ignored if there is one", () => {
  for (const message of [null, undefined, "text", {}])
    expect(rpcTransportMessageIn(message, { transportId: "id" })).toEqual([
      true,
    ]);
});
