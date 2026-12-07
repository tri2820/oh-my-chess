/**
 * Background worker. It owns the review request so the token never lives in a
 * page and so the call is not subject to the page's CORS rules.
 */

const REVIEW_URL = "https://tri2820--omc-review-api.us-east.modal.run/";
const TOKEN = process.env.OMC_REVIEW_TOKEN ?? "";

async function review(pgn: string) {
  if (!TOKEN) return { error: "no review token in the build" };
  const response = await fetch(REVIEW_URL, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ pgn, depth: 16 }),
  });
  if (!response.ok) return { error: `review service said ${response.status}` };
  return (await response.json()) as Record<string, unknown>;
}

chrome.runtime.onMessage.addListener((message: { type?: string; pgn?: string }, _sender, reply) => {
  if (message?.type !== "omc:review" || !message.pgn) return false;
  review(message.pgn)
    .then(reply)
    .catch((error: Error) => reply({ error: error.message }));
  return true;
});
