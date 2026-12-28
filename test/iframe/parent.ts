import * as rpcAnywhere from "../../src/index.ts";
import { delay } from "../utils.ts";

function addIframe(src: string) {
  const iframe = document.createElement("iframe");
  iframe.src = src;
  document.body.append(iframe);
  return iframe;
}

Object.assign(window, { rpcAnywhere, delay, addIframe });
