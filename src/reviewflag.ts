/**
 * Page world on game and review pages.
 *
 * chess.com computes Game Review in the browser with their own engine. The only
 * thing that stops it is `window.chesscom.analysis.canViewMoveFeedback`, which
 * their server sets to false once the daily limit is used up. Flipping it early
 * lets their dialog and their review page do their normal work, with their UI,
 * their labels and their icons.
 */
let announced = false;

function unlock() {
  const analysis = (window as unknown as { chesscom?: { analysis?: Record<string, unknown> } })
    .chesscom?.analysis;
  if (analysis && typeof analysis === "object") {
    analysis.canViewMoveFeedback = true;
    if (!announced) {
      announced = true;
      console.info("[omc] review unlocked");
    }
    return true;
  }
  return false;
}

// Their config is an inline script a few lines after document_start, and the app
// reads it when it boots, so keep trying briefly rather than once.
unlock();
const timer = setInterval(unlock, 2);
document.addEventListener("DOMContentLoaded", unlock);
setTimeout(() => {
  unlock();
  clearInterval(timer);
}, 15000);
