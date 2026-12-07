type Review = {
  depth?: number;
  accuracy: { white: number; black: number };
  counts: Record<"white" | "black", Record<string, number>>;
  moves: { ply: number; san: string; side: string; label: string; lossWinPct: number; evalCp: number }[];
  players?: { white: string; black: string; result: string };
};

const el = <T extends Element>(sel: string) => document.querySelector(sel) as T;

const id = new URL(location.href).searchParams.get("game");
const players = el<HTMLParagraphElement>("#players");
const accuracy = el<HTMLElement>("#accuracy");
const counts = el<HTMLElement>("#counts");
const moves = el<HTMLOListElement>("#moves");
const empty = el<HTMLElement>("#empty");

const ORDER = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "inaccuracy",
  "mistake",
  "miss",
  "blunder",
];

function render(review: Review) {
  const p = review.players;
  players.textContent = p ? `${p.white} vs ${p.black} · ${p.result} · depth ${review.depth}` : "";

  accuracy.innerHTML = `
    <div>White accuracy<b>${review.accuracy.white}</b></div>
    <div>Black accuracy<b>${review.accuracy.black}</b></div>`;

  const totals: Record<string, number> = {};
  for (const side of ["white", "black"] as const) {
    for (const [label, n] of Object.entries(review.counts[side] ?? {})) {
      totals[label] = (totals[label] ?? 0) + n;
    }
  }
  counts.innerHTML = ORDER.filter((label) => totals[label])
    .map((label) => `<span><b>${totals[label]}</b> ${label}</span>`)
    .join("");

  moves.innerHTML = review.moves
    .map((m) => {
      const number = Math.ceil(m.ply / 2);
      const prefix = m.side === "white" ? `${number}.` : `${number}…`;
      return `<li>
        <span class="num">${prefix}</span>
        <span class="san">${m.san}</span>
        <span class="label ${m.label}">${m.label}</span>
        <span class="loss">${m.lossWinPct ? `-${m.lossWinPct}%` : ""}</span>
      </li>`;
    })
    .join("");
}

async function boot() {
  if (!id) {
    empty.hidden = false;
    return;
  }
  const stored = await chrome.storage.local.get(`omc.review.${id}`);
  const entry = stored[`omc.review.${id}`] as { review: Review } | undefined;
  if (!entry?.review) {
    empty.hidden = false;
    return;
  }
  render(entry.review);
}

void boot();
