/**
 * Prints one element of the page on its own, in a hidden frame that carries the page's styles.
 *
 * window.print() on a dialog prints the dialog's scroll box: long documents were cut off or came out blank, because the
 * dialog is a fixed, transformed and clipped container.
 */
export async function printElement(element: HTMLElement | null, title: string, orientation: "portrait" | "landscape" = "portrait", paper: "A4" | "A3" = "A4"): Promise<boolean> {
  if (!element) return false;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  // Laid out at the paper's width (off screen), so the document keeps its desktop layout on paper.
  const [short, long] = paper === "A3" ? [1123, 1587] : [794, 1123];
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${orientation === "landscape" ? long : short}px;height:1123px;border:0;`;
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  const doc = win?.document;
  if (!win || !doc) { frame.remove(); return false; }

  doc.open();
  doc.write("<!DOCTYPE html><html><head><meta charset='utf-8'></head><body></body></html>");
  doc.close();
  doc.title = title;
  document.querySelectorAll('link[rel="stylesheet"], style').forEach((n) => {
    const copy = n.cloneNode(true) as HTMLElement;
    if (copy instanceof HTMLLinkElement || copy.tagName === "LINK") (copy as HTMLLinkElement).href = (n as HTMLLinkElement).href;
    doc.head.appendChild(copy);
  });
  const own = doc.createElement("style");
  own.textContent = `@page{size:${paper} ${orientation};margin:10mm}html,body{background:#fff!important;color:#111;margin:0;height:auto!important;overflow:visible!important}
*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}tr,.print-keep{break-inside:avoid}[data-print-hide]{display:none!important}`;
  doc.head.appendChild(own);
  doc.body.appendChild(doc.importNode(element, true));

  const settled = (el: HTMLElement, done: () => boolean) =>
    done() ? Promise.resolve() : new Promise<void>((resolve) => { el.addEventListener("load", () => resolve(), { once: true }); el.addEventListener("error", () => resolve(), { once: true }); });
  const pending = [
    ...Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).map((l) => settled(l, () => Boolean(l.sheet))),
    ...Array.from(doc.images).map((i) => settled(i, () => i.complete)),
  ];
  await Promise.race([Promise.all(pending), new Promise((resolve) => window.setTimeout(resolve, 4000))]);

  win.addEventListener("afterprint", () => window.setTimeout(() => frame.remove(), 300), { once: true });
  win.focus();
  win.print();
  // Browsers that never fire afterprint still get the frame removed.
  window.setTimeout(() => frame.remove(), 120000);
  return true;
}
