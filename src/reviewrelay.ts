/**
 * Isolated world. The page script cannot talk to the extension, so it asks over
 * a DOM event and this relays the request to the service worker.
 */

type Request = { id?: string; pgn?: string };
type Reply = { frameBytes?: string; error?: string };

document.addEventListener("omc:review-request", (event) => {
  const { id, pgn } = ((event as CustomEvent<Request>).detail ?? {}) as Request;
  if (!id || !pgn) return;

  const answer = (detail: Record<string, unknown>) =>
    document.dispatchEvent(new CustomEvent("omc:review-response", { detail: { id, ...detail } }));

  try {
    chrome.runtime.sendMessage({ type: "omc.review", pgn }, (reply) => {
      if (chrome.runtime.lastError) {
        answer({ error: chrome.runtime.lastError.message ?? "extension unreachable" });
        return;
      }
      const result = (reply ?? {}) as Reply;
      answer(result.error ? { error: result.error } : { frameBytes: result.frameBytes });
    });
  } catch (error) {
    answer({ error: String((error as Error)?.message ?? error) });
  }
});
