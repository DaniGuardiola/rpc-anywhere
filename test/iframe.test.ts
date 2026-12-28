import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { createIframeTransport } from "../src/index.ts";
import child from "./iframe/child.html";
import type { ChildSchema } from "./iframe/child.ts";
import parent from "./iframe/parent.html";
import type { Helpers } from "./iframe/parent.ts";

// set by the parent page, for the functions that run in it
declare const rpcAnywhere: Helpers["rpcAnywhere"];
declare const delay: Helpers["delay"];
declare const addIframe: Helpers["addIframe"];
declare const addOtherIframe: Helpers["addOtherIframe"];
declare const loadOf: Helpers["loadOf"];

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
}, 30_000); // the first start of Chrome is slow in CI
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
    await loadOf(iframe);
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

test("the filter gets the original event of messages that arrive early", async () => {
  const trusted = await inParent(async (src) => {
    const trusted: boolean[] = [];
    const transport = await rpcAnywhere.createIframeTransport(addIframe(src), {
      filter({ isTrusted }: MessageEvent) {
        trusted.push(isTrusted);
        return true;
      },
    });
    await delay(100);
    await rpcAnywhere.createRPC<ChildSchema>({ transport }).request.hi();
    return trusted;
  }, childUrls["cross-origin"]);
  expect(trusted).toEqual([true, true, true]);
});

test("the options object can be reused while connecting to an iframe", async () => {
  const response = await inParent(async (src) => {
    const options = { transportId: "default" };
    const connection = rpcAnywhere.createIframeTransport(
      addIframe(src),
      options,
    );
    options.transportId = "another";
    return await rpcAnywhere
      .createRPC<ChildSchema>({ transport: await connection })
      .request.hi();
  }, `${childUrls["same-origin"]}?transportId=default`);
  expect(response).toBe("hi");
});

test("message ports from another window are started", async () => {
  const response = await inParent(async () => {
    const { contentWindow } = await addOtherIframe();
    const { port1, port2 } = new (
      contentWindow as Window & typeof globalThis
    ).MessageChannel();
    rpcAnywhere.createRPC<ChildSchema>({
      transport: rpcAnywhere.createTransportFromMessagePort(port1),
      requestHandler: { hi: () => "hi" },
    });
    const transport = rpcAnywhere.createTransportFromMessagePort(port2);
    return await rpcAnywhere.createRPC<ChildSchema>({ transport }).request.hi();
  });
  expect(response).toBe("hi");
});

test("waits for a same-origin iframe that is half loaded", () => {
  let sent = 0;
  const iframe = Object.assign(new EventTarget(), {
    contentDocument: { URL: childUrls["same-origin"], readyState: "loading" },
    contentWindow: { postMessage: () => sent++ },
  });
  void createIframeTransport(iframe);
  expect(sent).toBe(0);
  iframe.dispatchEvent(new Event("load"));
  expect(sent).toBe(1);
});

test("connects again after a connected cross-origin iframe loads another page", async () => {
  const response = await inParent(async (src) => {
    const iframe = addIframe(src);
    await loadOf(iframe);
    await rpcAnywhere.createIframeTransport(iframe);
    iframe.src = `${src}?another`;
    await loadOf(iframe);
    const transport = await rpcAnywhere.createIframeTransport(iframe);
    return await rpcAnywhere.createRPC<ChildSchema>({ transport }).request.hi();
  }, childUrls["cross-origin"]);
  expect(response).toBe("hi");
});

test("an old call doesn't connect to a new same-origin page", async () => {
  const connected = await inParent(async (src) => {
    const connected: string[] = [];
    const connect = (name: string) =>
      rpcAnywhere
        .createIframeTransport(iframe)
        .then(() => connected.push(name));
    const iframe = await addOtherIframe();
    void connect("old");
    iframe.removeAttribute("srcdoc");
    iframe.src = src;
    await loadOf(iframe);
    await delay(100);
    await connect("new");
    return connected;
  }, childUrls["same-origin"]);
  expect(connected).toEqual(["new"]);
});

test("the iframe only accepts connections from its parent", async () => {
  const result = await inParent(async (src) => {
    const iframe = addIframe(src);
    await loadOf(iframe);
    const sibling = document.createElement("iframe");
    sibling.srcdoc = `<script>
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => parent.document.title = "connected to a sibling";
      const message = { "[iframe-transport]": "default" };
      parent.frames[0].postMessage(message, "*", [port2]);
    </script>`;
    document.body.append(sibling);
    await delay(200);
    if (document.title) return document.title;
    const transport = await rpcAnywhere.createIframeTransport(iframe);
    return await rpcAnywhere.createRPC<ChildSchema>({ transport }).request.hi();
  }, childUrls["cross-origin"]);
  expect(result).toBe("hi");
});

test("the iframe only accepts connections from the allowed origins", async () => {
  const connect = (allowedOrigins: string[]) =>
    inParent(
      (src) =>
        Promise.race([
          rpcAnywhere
            .createIframeTransport(addIframe(src))
            .then(() => "connected"),
          delay(500).then(() => "timed out"),
        ]),
      `${childUrls["cross-origin"]}?${new URLSearchParams(
        allowedOrigins.map((origin) => ["allowedOrigin", origin]),
      )}`,
    );
  const { origin } = server.url;
  expect(await connect([origin])).toBe("connected");
  expect(await connect(["https://example.com", origin])).toBe("connected");
  expect(await connect(["https://example.com"])).toBe("timed out");
});

test("the iframe ignores other messages while it waits", async () => {
  const errors = await inParent(async (src) => {
    const iframe = addIframe(src);
    await loadOf(iframe);
    const errors: string[] = [];
    iframe.contentWindow!.addEventListener("error", ({ message }) =>
      errors.push(message),
    );
    iframe.contentWindow!.postMessage(null);
    await rpcAnywhere.createIframeTransport(iframe);
    return errors;
  }, childUrls["same-origin"]);
  expect(errors).toEqual([]);
});
