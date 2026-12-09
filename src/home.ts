/**
 * Adds one card to the home dashboard, in front of Play Online.
 *
 * The dashboard is server rendered with hashed CSS-module class names, so the
 * card is copied from the live Play Online card rather than restating classes:
 * same tag, same classes, and only the branch that holds the title is kept.
 * The title is then swapped and one line is added under it.
 *
 * The card is the first ancestor of the Play Online title that also holds a
 * button, which is the real card and not the row that contains several of them.
 * Its placement styles are reset after cloning, so the copy flows as a normal
 * item instead of landing on top of the original.
 */

const TITLE = "Oh My Chess";
const LINE = "Enjoy chess & more!";
const ANCHOR = "Play Online";
const MARK = "home-card";

function textNodes(text: string): HTMLElement[] {
  const found: HTMLElement[] = [];
  const nodes = document.querySelectorAll<HTMLElement>("h1, h2, h3, h4, p, span, div, a");
  for (const node of nodes) {
    if (node.querySelector("*")) continue;
    if ((node.textContent ?? "").trim() !== text) continue;
    found.push(node);
  }
  return found;
}

/** The card is the nearest ancestor of the title that also holds a button. */
function cardAround(title: HTMLElement): HTMLElement | null {
  for (
    let element: HTMLElement | null = title.parentElement;
    element && element !== document.body;
    element = element.parentElement
  ) {
    if (!element.querySelector("button")) continue;
    const rect = element.getBoundingClientRect();
    if (rect.height >= 200) return element;
  }
  return null;
}

function pathWithin(root: HTMLElement, node: HTMLElement): number[] {
  const path: number[] = [];
  let current: HTMLElement | null = node;
  while (current && current !== root) {
    const parent: HTMLElement | null = current.parentElement;
    if (!parent) return [];
    path.unshift([...parent.children].indexOf(current));
    current = parent;
  }
  return path;
}

/** Drop every sibling along the path, keeping only the branch that holds the title. */
function pruneTo(root: HTMLElement, path: number[]): HTMLElement {
  let node = root;
  for (const index of path) {
    const children = [...node.children];
    for (const [position, child] of children.entries()) {
      if (position !== index) child.remove();
    }
    const kept = node.children[0];
    if (!kept) return node;
    node = kept as HTMLElement;
  }
  return node;
}

function buildCard(card: HTMLElement, title: HTMLElement): HTMLElement {
  const clone = card.cloneNode(true) as HTMLElement;
  clone.setAttribute("data-omc", MARK);

  const cloneTitle = pruneTo(clone, pathWithin(card, title));
  cloneTitle.textContent = TITLE;

  // A copied id would collide with the card it came from.
  clone.removeAttribute("id");
  for (const element of clone.querySelectorAll<HTMLElement>("[id]")) {
    element.removeAttribute("id");
  }

  // Keep the card look, drop any placement that would put it on the original.
  clone.style.gridArea = "auto";
  clone.style.gridColumn = "auto";
  clone.style.gridRow = "auto";
  clone.style.position = "static";
  clone.style.transform = "none";

  const line = document.createElement("p");
  line.textContent = LINE;
  line.style.cssText =
    "margin: 6px 0 0; font-size: 14px; line-height: 1.4; font-weight: 400; opacity: 0.7;";
  clone.append(line);

  return clone;
}

function mount(): void {
  if (document.querySelector(`[data-omc="${MARK}"]`)) return;

  for (const title of textNodes(ANCHOR)) {
    const card = cardAround(title);
    if (!card) continue;
    card.parentElement?.insertBefore(buildCard(card, title), card);
    return;
  }
}

let scheduled = false;
function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    mount();
  });
}

new MutationObserver(schedule).observe(document.documentElement, {
  childList: true,
  subtree: true,
});

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mount, { once: true });
} else {
  mount();
}
