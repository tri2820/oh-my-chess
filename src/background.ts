/**
 * Service worker. Holds the review service token, which must not be reachable
 * from the chess.com page, and is not subject to the page's CORS rules.
 *
 * Uses a long-lived Port with 15s ping/pong messages so Chrome MV3 never kills
 * the service worker mid-fetch during a >30s Modal cold start.
 */

const REVIEW_URL = process.env.OMC_REVIEW_URL ?? "https://tri2820--omc-review-api.us-east.modal.run/";
const REVIEW_TOKEN = process.env.OMC_REVIEW_TOKEN ?? "";
const TIMEOUT_MS = 180_000;

type Incoming = { type?: string; pgn?: string };

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "omc.review") return;

  let closed = false;
  const controller = new AbortController();

  port.onDisconnect.addListener(() => {
    closed = true;
    controller.abort();
  });

  port.onMessage.addListener((raw) => {
    const message = (raw ?? {}) as Incoming;
    if (message.type === "ping") {
      if (!closed) {
        try {
          port.postMessage({ type: "pong" });
        } catch {}
      }
      return;
    }

    if (message.type !== "omc.review" || !message.pgn) return;

    void review(message.pgn, controller.signal)
      .then((result) => {
        if (!closed) port.postMessage(result);
      })
      .catch((error) => {
        if (!closed) port.postMessage({ error: String((error as Error)?.message ?? error) });
      });
  });
});

async function review(
  pgn: string,
  outerSignal: AbortSignal,
): Promise<{ frameBytes?: string; error?: string }> {
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  outerSignal.addEventListener("abort", onOuterAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(REVIEW_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${REVIEW_TOKEN}`,
      },
      body: JSON.stringify({ pgn }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) return { error: body?.detail ?? `review service ${response.status}` };
    if (body?.error) return { error: String(body.error) };
    if (!body?.frameBytes) return { error: "review service returned no document" };
    return { frameBytes: body.frameBytes };
  } finally {
    clearTimeout(timer);
    outerSignal.removeEventListener("abort", onOuterAbort);
  }
}
