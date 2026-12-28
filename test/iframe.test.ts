import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import type * as RPCAnywhere from "../src/index.ts";
import child from "./iframe/child.html";
import type { ChildSchema } from "./iframe/child.ts";
import parent from "./iframe/parent.html";
import type { delay as Delay } from "./utils.ts";

// set by the parent page, for the functions that run in it
declare const rpcAnywhere: typeof RPCAnywhere;
declare const delay: typeof Delay;
declare function addIframe(src: string): HTMLIFrameElement;

const serve = () =>
  Bun.serve({
    port: 0,
    development: false,
    routes: { "/parent": parent, "/child": child },
  });
const server = serve();
const otherServer = serve();
const childUrls = {
  "same-origin": `${server.url.origin}/child`,
  "cross-origin": `${otherServer.url.origin}/child`,
};

let view: Bun.WebView;
beforeEach(async () => {
  view = new Bun.WebView({
    backend:
      process.platform === "darwin" ? "webkit" : { type: "chrome", url: false },
  });
  await view.navigate(`${server.url.origin}/parent`);
});
afterEach(() => view.close());
afterAll(() => Promise.all([server.stop(true), otherServer.stop(true)]));

/** Runs a function in the parent page. It can't use variables of this file. */
function inParent<Args extends unknown[], Result>(
  fn: (...args: Args) => Promise<Result>,
  ...args: Args
) {
  return view.evaluate<Result>(`(async () => {
    if (document.readyState !== "complete")
      await new Promise((resolve) => addEventListener("load", resolve));
    return await (${fn.toString()})(...${JSON.stringify(args)});
  })()`);
}

test.each([
  ["same-origin", ""],
  ["cross-origin", ""],
  ["same-origin", "?connectAfter=200"],
  ["cross-origin", "?connectAfter=200"],
  ["same-origin", "?createRPCAfter=200"],
  ["cross-origin", "?createRPCAfter=200"],
] as const)("connects to a %s iframe (%p)", async (type, params) => {
  const response = await inParent(async (src) => {
    const transport = await rpcAnywhere.createIframeTransport(addIframe(src));
    return await rpcAnywhere.createRPC<ChildSchema>({ transport }).request.hi();
  }, childUrls[type] + params);
  expect(response).toBe("hi");
});

test("connects to a cross-origin iframe that has already loaded", async () => {
  const response = await inParent(async (src) => {
    const iframe = addIframe(src);
    await new Promise((resolve) => iframe.addEventListener("load", resolve));
    const transport = await rpcAnywhere.createIframeTransport(iframe);
    return await rpcAnywhere.createRPC<ChildSchema>({ transport }).request.hi();
  }, childUrls["cross-origin"]);
  expect(response).toBe("hi");
});

test("waits for a same-origin iframe to load", async () => {
  const urls = await inParent(async (src) => {
    const iframe = addIframe(src);
    const urls: string[] = [];
    iframe.contentWindow!.addEventListener("message", () =>
      urls.push(iframe.contentDocument!.URL),
    );
    await rpcAnywhere.createIframeTransport(iframe);
    return urls;
  }, childUrls["same-origin"]);
  expect(urls).not.toContain("about:blank");
});

test("rejects when the target origin is invalid", async () => {
  const error = await inParent(
    (src) =>
      rpcAnywhere
        .createIframeTransport(addIframe(src), { targetOrigin: "invalid" })
        .then(
          () => "connected",
          (error: Error) => error.name,
        ),
    childUrls["cross-origin"],
  );
  expect(error).toBe("SyntaxError");
});

test("keeps what the iframe sends before the parent creates its RPC", async () => {
  const received = await inParent(async (src) => {
    const transport = await rpcAnywhere.createIframeTransport(addIframe(src));
    await delay(100);
    const received: string[] = [];
    const rpc = rpcAnywhere.createRPC<ChildSchema>({ transport });
    rpc.addMessageListener("hello", (payload) => received.push(payload));
    await rpc.request.hi();
    return received;
  }, childUrls["cross-origin"]);
  expect(received).toEqual(["first", "second"]);
});
