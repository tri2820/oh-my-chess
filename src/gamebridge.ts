/**
 * Page world on game pages. Content scripts cannot read `window.context`, so
 * this reads the signed in username and hands it over with postMessage.
 */
function announce() {
  const username = (window as unknown as { context?: { user?: { username?: string } } }).context
    ?.user?.username;
  if (username) {
    window.postMessage({ __omc: "user", username }, "*");
    return true;
  }
  return false;
}

// Keep announcing for a while: the content script attaches its listener later
// than document_start, so a single early message would be missed.
announce();
const timer = setInterval(announce, 1000);
setTimeout(() => clearInterval(timer), 30000);
