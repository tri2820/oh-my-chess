/**
 * Service worker. Holds the review service token, which must not be reachable
 * from the chess.com page, and is not subject to the page's CORS rules.
 */

const REVIEW_URL = process.env.OMC_REVIEW_URL ?? "https://tri2820--omc-review-api.us-east.modal.run/";
const REVIEW_TOKEN = process.env.OMC_REVIEW_TOKEN ?? "";
const TIMEOUT_MS = 180_000;

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  const { type, pgn } = (message ?? {}) as { type?: string; pgn?: string };
  if (type !== "omc.review" || !pgn) return;
  review(pgn)
    .then(respond)
    .catch((error) => respond({ error: String(error?.message ?? error) }));
  return true;
});

async function review(pgn: string): Promise<{ frameBytes?: string; error?: string }> {
  const controller = new AbortController();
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
  }
}
