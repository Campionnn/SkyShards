import { describe, expect, it, vi } from "vitest";
import { onRequest } from "../../functions/_middleware";

// The share links' Pages Function (functions/_middleware.ts) with a fake Pages context: it fails open. An asset server
// that throws or rejects (the page and the HEAD branch) sends the request on (context.next(): _redirects serves the app
// shell), never a 500 (S8 verifier P2-3). "abc" is a code that doesn't decode, so the head is the generic one and nothing
// reaches the network (src/test/setup.ts fails any other fetch).

const SHARE_URL = "https://skyshards.com/c/abc";
const INDEX = '<!doctype html><html><head><title>SkyShards</title></head><body><div id="root"></div></body></html>';

type Assets = (input: Request | string | URL) => Promise<Response>;

const contextFor = (method: "GET" | "HEAD", assets: Assets, url = SHARE_URL) => {
  const next = vi.fn(async () => new Response("shell from _redirects", { status: 200, headers: { "Content-Type": "text/html" } }));
  return {
    next,
    context: { request: new Request(url, { method }), env: { ASSETS: { fetch: assets } }, next, waitUntil: () => {} },
  };
};

const rejecting: Assets = () => Promise.reject(new Error("asset server down"));
const throwing: Assets = () => {
  throw new Error("asset binding missing");
};
const index: Assets = async () => new Response(INDEX, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });

describe("functions/_middleware: fails open", () => {
  it.each([
    ["GET", "rejects", rejecting],
    ["GET", "throws", throwing],
    ["HEAD", "rejects", rejecting],
    ["HEAD", "throws", throwing],
  ] as const)("%s, the asset fetch %s: the request goes on (context.next()), no 500", async (method, _how, assets) => {
    const { context, next } = contextFor(method, assets);
    const response = await onRequest(context);
    expect(next).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("shell from _redirects");
  });

  it("with the asset server up: HEAD answers the GET's headers itself (noindex), GET the page", async () => {
    const head = contextFor("HEAD", index);
    const headResponse = await onRequest(head.context);
    expect(head.next).not.toHaveBeenCalled();
    expect(headResponse.status).toBe(200);
    expect(headResponse.headers.get("X-Robots-Tag")).toBe("noindex");
    // GET: HTMLRewriter exists only in the Workers runtime, so here the rewrite fails and the page goes out as it is.
    const get = contextFor("GET", index);
    const getResponse = await onRequest(get.context);
    expect(get.next).not.toHaveBeenCalled();
    expect(getResponse.status).toBe(200);
    expect(await getResponse.text()).toBe(INDEX);
  });

  it("leaves other paths and methods alone", async () => {
    const other = contextFor("GET", rejecting, "https://skyshards.com/recipes");
    await onRequest(other.context);
    expect(other.next).toHaveBeenCalledTimes(1);
    const post = { ...contextFor("GET", rejecting).context, request: new Request(SHARE_URL, { method: "POST" }) };
    const postNext = vi.spyOn(post, "next");
    await onRequest(post);
    expect(postNext).toHaveBeenCalledTimes(1);
  });
});
