/**
 * Runs on a finished game page. Asks the review service for the moves once,
 * then draws a small chess.com style card: accuracy, the positive
 * classifications and a link to the full review.
 */

type Review = {
  accuracy: { white: number; black: number };
  counts: Record<"white" | "black", Record<string, number>>;
  moves: { ply: number; san: string; side: "white" | "black"; label: string; lossWinPct: number }[];
  players?: { white: string; black: string; result: string };
  error?: string;
};

const MONTHS = 2;
const POLL_MS = 3000;
const GIVE_UP_MS = 4 * 60 * 1000;

let handled: string | null = null;
let startedAt = 0;
let currentUser: string | null = null;

window.addEventListener("message", (event: MessageEvent) => {
  const data = event.data as { __omc?: string; username?: string } | undefined;
  if (data?.__omc === "user" && data.username) currentUser = data.username;
});

function gameId() {
  return location.pathname.match(/^\/game\/(?:live|daily)\/(\d+)/)?.[1] ?? null;
}

function username() {
  return currentUser;
}

function recentMonths() {
  const now = new Date();
  const out: string[] = [];
  for (let i = 0; i < MONTHS; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(`${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

async function findPgn(id: string, user: string) {
  for (const month of recentMonths()) {
    const res = await fetch(`https://api.chess.com/pub/player/${user}/games/${month}`);
    if (!res.ok) continue;
    const data = (await res.json()) as { games?: { url: string; pgn?: string }[] };
    const game = (data.games ?? []).find((g) => String(g.url).endsWith(id));
    if (game?.pgn) return game.pgn;
  }
  return null;
}

const POSITIVE = ["brilliant", "great", "best"];
const NEGATIVE = ["miss", "mistake", "blunder"];

function countsRow(review: Review) {
  const total: Record<string, number> = {};
  for (const side of ["white", "black"] as const) {
    for (const [label, n] of Object.entries(review.counts?.[side] ?? {})) {
      total[label] = (total[label] ?? 0) + n;
    }
  }
  return [...POSITIVE, ...NEGATIVE]
    .filter((label) => total[label])
    .map((label) => `<span class="omc-pill"><b>${total[label]}</b> ${label}</span>`)
    .join("");
}

function drawCard(review: Review, id: string) {
  document.getElementById("omc-card")?.remove();
  const host = document.createElement("div");
  host.id = "omc-card";
  Object.assign(host.style, {
    position: "fixed",
    left: "16px",
    bottom: "16px",
    zIndex: "2147483000",
    width: "320px",
  } as CSSStyleDeclaration);
  const root = host.attachShadow({ mode: "open" });
  const url = chrome.runtime.getURL(`review.html?game=${id}`);
  root.innerHTML = `
    <style>
      :host { all: initial }
      .card {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
        background: #262421; color: #eee; border: 1px solid #3d3a37; border-radius: 10px;
        padding: 14px 16px; box-shadow: 0 10px 30px rgba(0,0,0,.45);
      }
      .title { font-size: 15px; font-weight: 800; display: flex; align-items: center; gap: 8px; }
      .title span { background: #81b64c; color: #1b1a18; border-radius: 4px; font-size: 10px; padding: 2px 5px; }
      .acc { display: flex; gap: 18px; margin: 10px 0 8px; }
      .acc div { font-size: 12px; color: #9c9a99; }
      .acc b { display: block; font-size: 20px; color: #fff; font-weight: 800; }
      .pills { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
      .omc-pill { font-size: 11px; background: #2b2926; border: 1px solid #3d3a37; border-radius: 20px; padding: 3px 8px; color: #d6d4d2; }
      .omc-pill b { color: #fff; }
      a.go {
        display: block; text-align: center; text-decoration: none; font-weight: 700; font-size: 14px;
        background: #81b64c; color: #fff; border-radius: 7px; padding: 9px 12px; box-shadow: 0 3px 0 #4e7837;
      }
      a.go:hover { background: #a3d160 }
      .close { position: absolute; right: 10px; top: 8px; cursor: pointer; color: #9c9a99; font-size: 16px; background: none; border: 0 }
    </style>
    <div class="card">
      <button class="close" title="dismiss">&times;</button>
      <div class="title">Game Review <span>oh my chess</span></div>
      <div class="acc">
        <div>White<b>${review.accuracy?.white ?? 0}</b></div>
        <div>Black<b>${review.accuracy?.black ?? 0}</b></div>
      </div>
      <div class="pills">${countsRow(review)}</div>
      <a class="go" href="${url}" target="_blank" rel="noopener">Open review</a>
    </div>`;
  root.querySelector(".close")?.addEventListener("click", () => host.remove());
  document.body.appendChild(host);
}

async function tick() {
  const id = gameId();
  if (!id || handled === id) return;
  const user = username();
  if (!user) return;

  if (!startedAt) startedAt = Date.now();
  if (Date.now() - startedAt > GIVE_UP_MS) return;

  const pgn = await findPgn(id, user);
  if (!pgn || /\[Result "\*"\]/.test(pgn)) return;

  handled = id;
  const review = (await chrome.runtime.sendMessage({ type: "omc:review", pgn })) as Review;
  if (!review || review.error) {
    console.warn("[omc] review failed", review?.error);
    return;
  }
  await chrome.storage.local.set({ [`omc.review.${id}`]: { review, at: Date.now() } });
  drawCard(review, id);
}

console.log("[omc] game script loaded on", location.pathname);
startedAt = Date.now();
setInterval(() => void tick().catch((e) => console.warn("[omc] tick failed", e?.message ?? e)), POLL_MS);
void tick().catch((e) => console.warn("[omc] first tick failed", e?.message ?? e));
