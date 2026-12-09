/**
 * Adds one section to the top of the home dashboard, above the card that holds
 * Play Online.
 *
 * The dashboard is server rendered with hashed CSS-module class names. The
 * section is copied from the dark card panel that wraps the Play Online column
 * rather than restating classes, then only the title branch is kept and one
 * line is added. Its grid placement is reset so it becomes its own block above
 * the panel instead of a column inside it.
 */

const TITLE = "Oh My Chess";
const LINE = "Enjoy chess & more!";
const ANCHOR = "Play Online";
const MARK = "home-section";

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

/** The column that holds the title, then the card that holds the buttons. */
function columnAround(title: HTMLElement): HTMLElement | null {
  for (
    let element: HTMLElement | null = title.parentElement;
    element && element !== document.body;
    element = element.parentElement
  ) {
    if (!element.querySelector("button")) continue;
    if (element.getBoundingClientRect().height >= 200) return element;
  }
  return null;
}

/** The dark rounded panel the column sits in, above the column itself. */
function panelAround(column: HTMLElement): HTMLElement | null {
  for (
    let element: HTMLElement | null = column;
    element && element !== document.body;
    element = element.parentElement
  ) {
    const style = getComputedStyle(element);
    const radius = parseFloat(style.borderTopLeftRadius) || 0;
    const background = style.backgroundColor;
    const painted = background !== "" && background !== "rgba(0, 0, 0, 0)" && background !== "transparent";
    if (painted && radius >= 4) return element;
  }
  return null;
}

function buildSection(panel: HTMLElement, title: HTMLElement): HTMLElement {
  const section = panel.cloneNode(false) as HTMLElement;
  section.setAttribute("data-omc", MARK);
  section.removeAttribute("id");
  section.style.display = "block";
  section.style.height = "auto";
  section.style.minHeight = "0";
  section.style.gridTemplateColumns = "none";
  section.style.marginBottom = "0";
  if ((parseFloat(getComputedStyle(panel).paddingTop) || 0) === 0) {
    section.style.padding = "16px";
  }

  const heading = title.cloneNode(false) as HTMLElement;
  heading.textContent = TITLE;
  section.append(heading);

  const line = document.createElement("p");
  line.textContent = LINE;
  line.style.cssText =
    "margin: 6px 0 0; font-size: 14px; line-height: 1.4; font-weight: 400; opacity: 0.7;";
  section.append(line);

  return section;
}

function mount(): void {
  if (document.querySelector(`[data-omc="${MARK}"]`)) return;

  for (const title of textNodes(ANCHOR)) {
    const column = columnAround(title);
    if (!column) continue;
    const panel = panelAround(column);
    if (!panel || !panel.parentElement) continue;
    const section = buildSection(panel, title);
    panel.style.marginTop = "0px";
    panel.parentElement.insertBefore(section, panel);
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
