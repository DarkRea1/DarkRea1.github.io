import { refreshTraffic } from "./traffic.js";
import { applyBBCode } from "./bbcode.js";
import { openNoteEditor, readHiddenNote } from "./editor.js";
import { bringMusicToFront } from "./appearance.js";

const reader = document.querySelector("#note-reader");
const title = document.querySelector("#reader-title");
const status = document.querySelector("#reader-status");
const fallback = document.querySelector("#reader-fallback");
const frame = document.querySelector("#reader-content");
const editButton = document.querySelector("#edit-read-note");
let pending;
let opener;

function resolveUrl(value, pageUrl) {
  try {
    return new URL(value, pageUrl);
  } catch {
    return null;
  }
}

function articleDocument(article, pageUrl) {
  article.querySelectorAll("script, style, base, meta, iframe, object, embed, form").forEach((node) => node.remove());
  for (const link of article.querySelectorAll("a[href]")) {
    const href = link.getAttribute("href");
    const destination = resolveUrl(href, pageUrl);
    if (!destination || !["https:", "http:", "mailto:", "tel:"].includes(destination.protocol)) {
      link.removeAttribute("href");
    } else if (!href.startsWith("#")) {
      link.href = destination.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
  }
  for (const element of article.querySelectorAll("[src]")) {
    const source = resolveUrl(element.getAttribute("src"), pageUrl);
    if (source && ["https:", "http:", "data:"].includes(source.protocol)) element.setAttribute("src", source.href);
    else element.removeAttribute("src");
    element.removeAttribute("srcset");
  }
  for (const source of article.querySelectorAll("picture > source")) source.remove();

  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; media-src https:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<base href="about:srcdoc">
<style>
html{scrollbar-width:none}html::-webkit-scrollbar{display:none}
body{color:#17213b;background:transparent;font:16px/1.75 system-ui,sans-serif;margin:clamp(.85rem,3vw,1.6rem);overflow-wrap:anywhere}
article>:first-child{margin-top:0}img,video{max-width:100%;height:auto}pre{overflow:auto;background:#eef3fb;padding:.8rem;border-radius:.45rem}
table{border-collapse:collapse;width:100%}th,td{padding:.35rem .55rem;border:1px solid #cbd5e1}th{background:#eef3fb}a{color:#1752a1}
blockquote{margin-inline:0;padding-inline:1rem;border-inline-start:.2rem solid #c7d6e8}
</style><article>${article.innerHTML}</article></html>`;
}

async function openNote(link) {
  const controller = new AbortController();
  pending?.abort();
  pending = controller;
  opener = link;
  title.textContent = link.textContent;
  status.textContent = "正在加载笔记…";
  status.hidden = false;
  fallback.href = link.href;
  fallback.hidden = true;
  frame.hidden = true;
  if (!reader.open) reader.showModal();
  bringMusicToFront();

  try {
    let article;
    if (link.closest("[data-hidden-note]")) {
      article = await readHiddenNote(link.dataset.noteSlug);
    } else {
      const response = await fetch(link.href, { signal: controller.signal, mode: "same-origin" });
      if (!response.ok) throw new Error();
      const page = new DOMParser().parseFromString(await response.text(), "text/html");
      article = page.querySelector("article.markdown");
      applyBBCode(article);
    }
    if (pending !== controller || !reader.open) return;
    if (!article) throw new Error();
    frame.srcdoc = articleDocument(article, link.href);
    frame.hidden = false;
    refreshTraffic(true);
    status.hidden = true;
  } catch {
    if (controller.signal.aborted || pending !== controller || !reader.open) return;
    status.textContent = "笔记暂时无法加载。";
    fallback.hidden = false;
  }
}

document.querySelector(".home-grid").addEventListener("click", (event) => {
  const link = event.target.closest("[data-read-note]");
  if (!link || event.defaultPrevented || event.button !== 0 ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  openNote(link);
});
document.querySelector("#close-reader").addEventListener("click", () => reader.close());
editButton?.addEventListener("click", () => {
  if (opener) openNoteEditor(opener.dataset.noteSlug, editButton);
});
document.addEventListener("editor-locked", () => {
  if (reader.open && opener?.closest("[data-hidden-note]")) reader.close();
});
reader.addEventListener("close", () => {
  bringMusicToFront();
  pending?.abort();
  pending = undefined;
  frame.removeAttribute("srcdoc");
  opener?.focus({ preventScroll: true });
});
