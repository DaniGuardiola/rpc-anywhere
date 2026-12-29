import {
  createRPC,
  createRPCRequestHandler,
  createWorkerParentTransport,
  type RPCSchema,
} from "../src/index.ts";

const requestHandler = createRPCRequestHandler({
  add: ({ a, b }: { a: number; b: number }) => a + b,
});

export type WorkerSchema = RPCSchema<
  { messages: { ready: void } },
  typeof requestHandler
>;

const rpc = createRPC<WorkerSchema>({
  transport: createWorkerParentTransport({ transportId: "worker" }),
  requestHandler,
});
rpc.send.ready();
