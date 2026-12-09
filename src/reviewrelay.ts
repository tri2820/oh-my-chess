/**
 * Isolated world. The page script cannot talk to the extension directly, so it
 * asks over a DOM event and this relays the request over a persistent Port.
 *
 * Chrome MV3 terminates service workers after 30s of no extension events even
 * while a fetch() is in flight (such as a cold Modal container boot). Sending
 * a ping over the open Port every 15s resets Chrome's 30s idle clock, and
 * onDisconnect guarantees the page never hangs silently if the worker stops.
 */

type Request = { id?: string; pgn?: string };
type PortMessage = { type?: string; frameBytes?: string; error?: string };

const KEEPALIVE_MS = 15_000;

document.addEventListener("omc:review-request", (event) => {
  const { id, pgn } = ((event as CustomEvent<Request>).detail ?? {}) as Request;
  if (!id || !pgn) return;

  let settled = false;
  let keepalive: ReturnType<typeof setInterval> | undefined;
  let port: chrome.runtime.Port | undefined;

  const finish = (detail: { frameBytes?: string; error?: string }) => {
    if (settled) return;
    settled = true;
    if (keepalive !== undefined) clearInterval(keepalive);
    try {
      port?.disconnect();
    } catch {}
    document.dispatchEvent(new CustomEvent("omc:review-response", { detail: { id, ...detail } }));
  };

  try {
    port = chrome.runtime.connect({ name: "omc.review" });

    port.onMessage.addListener((raw) => {
      const reply = (raw ?? {}) as PortMessage;
      if (reply.type === "pong") return;
      finish(reply.error ? { error: reply.error } : { frameBytes: reply.frameBytes });
    });

    port.onDisconnect.addListener(() => {
      finish({ error: chrome.runtime.lastError?.message ?? "extension service worker disconnected" });
    });

    keepalive = setInterval(() => {
      try {
        port?.postMessage({ type: "ping" });
      } catch {
        finish({ error: "extension connection lost" });
      }
    }, KEEPALIVE_MS);

    port.postMessage({ type: "omc.review", pgn });
  } catch (error) {
    finish({ error: String((error as Error)?.message ?? error) });
  }
});
