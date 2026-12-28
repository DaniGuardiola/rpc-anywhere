import {
  createIframeParentTransport,
  createRPC,
  type RPCSchema,
} from "../../src/index.ts";
import { delay } from "../utils.ts";

export type ChildSchema = RPCSchema<{
  requests: { hi: { response: string } };
  messages: { hello: string };
}>;

const params = new URLSearchParams(location.search);
const allowedOrigin = params.getAll("allowedOrigin");
const transportId = params.get("transportId");
const transport = await createIframeParentTransport({
  ...(allowedOrigin.length > 0 && { allowedOrigin }),
  ...(transportId && { transportId }),
});
await delay(Number(params.get("createRPCAfter")));
const rpc = createRPC<ChildSchema>({
  transport,
  requestHandler: { hi: () => "hi" },
});
rpc.send("hello", "first");
rpc.send("hello", "second");
