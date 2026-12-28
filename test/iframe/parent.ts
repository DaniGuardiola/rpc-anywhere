import * as rpcAnywhere from "../../src/index.ts";
import { delay } from "../utils.ts";

function addIframe(src: string) {
  const iframe = document.createElement("iframe");
  iframe.src = src;
  document.body.append(iframe);
  return iframe;
}

/** Adds an iframe that doesn't use the library. */
async function addOtherIframe() {
  const iframe = document.createElement("iframe");
  iframe.srcdoc = "<p>Hi</p>";
  document.body.append(iframe);
  await loadOf(iframe);
  return iframe;
}

function loadOf(iframe: HTMLIFrameElement) {
  return new Promise((resolve) =>
    iframe.addEventListener("load", resolve, { once: true }),
  );
}

const helpers = { rpcAnywhere, delay, addIframe, addOtherIframe, loadOf };
Object.assign(window, helpers);

export type Helpers = typeof helpers;
