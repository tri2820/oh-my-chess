/**
 * Runs in the page itself (world: MAIN) across chess.com (including /play/online SPA transitions to /game/*).
 *
 * Their Game Review click handler asks GET /callback/analysis/user/allowed and
 * stays on the game page with an upgrade dialog when the server says the quota
 * is used up. We answer that one request with "allowed", so their own handler
 * keeps deciding the rest: same tab or new tab, Safari's anchor fallback, the
 * translated label, the game over dialog and the tally all work unchanged.
 *
 * Guests never reach the check: their click handler opens the sign-up dialog
 * before it asks. We leave that path alone.
 */

const ALLOWED_PATH = "/callback/analysis/user/allowed";

function requestUrl(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  return (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
}

function isAllowedRequest(input: RequestInfo | URL, init?: RequestInit): boolean {
  if (requestMethod(input, init) !== "GET") return false;
  try {
    const path = new URL(requestUrl(input), location.href).pathname.replace(/\/+$/, "");
    return path.endsWith(ALLOWED_PATH);
  } catch {
    return requestUrl(input).split(/[?#]/)[0]!.replace(/\/+$/, "").endsWith(ALLOWED_PATH);
  }
}

const nativeFetch = window.fetch.bind(window);

window.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  if (!isAllowedRequest(input, init)) return nativeFetch(input, init);

  return new Response(JSON.stringify({ allowed: true, quotaType: "day" }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;
