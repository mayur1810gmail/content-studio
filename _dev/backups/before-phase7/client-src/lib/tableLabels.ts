/**
 * On phones tables turn into cards (see refine.css). Each cell then needs its
 * column name, so this copies every header's text onto the cells below it as
 * data-label. Runs on any table, whenever the page changes.
 */
function label(table: HTMLTableElement) {
  const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent?.trim() ?? "");
  if (!heads.length) return;
  for (const row of table.querySelectorAll("tbody tr")) {
    [...row.children].forEach((cell, i) => {
      const text = heads[i];
      if (text && cell.getAttribute("data-label") !== text) cell.setAttribute("data-label", text);
      else if (!text && cell.hasAttribute("data-label")) cell.removeAttribute("data-label");
    });
  }
}

export function labelTables(root: HTMLElement) {
  let queued = false;
  const run = () => {
    queued = false;
    root.querySelectorAll("table").forEach((t) => label(t as HTMLTableElement));
  };
  new MutationObserver(() => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(run);
    }
  }).observe(root, { childList: true, subtree: true });
  run();
}
