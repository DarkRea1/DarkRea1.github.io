const inline = { b: "strong", i: "em", u: "u", s: "s", del: "del", sub: "sub", sup: "sup", mark: "mark" };
const tags = /\[(\/?)(b|i|u|s|del|sub|sup|mark|color|size|url|img|quote|code|spoiler|list|left|center|right|align|br|\*)(?:=([^\]\r\n]{1,2048}))?\]/gi;

function safeAddress(value, image) {
  if (!value || /[\s\x00-\x1f\\]/.test(value)) return false;
  try {
    const url = new URL(value, "https://example.org/");
    return (url.protocol === "https:" || (!image && ["http:", "mailto:"].includes(url.protocol)))
      && !url.username && !url.password;
  } catch { return false; }
}

function wrapper(doc, tag, arg, range) {
  const make = name => doc.createElement(name);
  if (inline[tag]) return make(inline[tag]);
  const box = make("span");
  switch (tag) {
    case "color":
      if (!/^(?:#[\da-f]{3,8}|[a-z]{3,24})$/i.test(arg)) return;
      box.style.color = arg;
      if (!box.style.color) return;
      // Give light colors a dark backing on the translucent page and white preview.
      const rgb = box.style.color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
      if (rgb) {
        const [r, g, b] = rgb.slice(1).map(channel => {
          const c = Number(channel) / 255;
          return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
        });
        if (.2126 * r + .7152 * g + .0722 * b > .183) {
          box.style.backgroundColor = "#101421";
          box.style.borderRadius = ".18em";
          box.style.boxDecorationBreak = "clone";
        }
      }
      return box;
    case "size": {
      if (!/^\d{1,3}(?:px)?$/i.test(arg)) return;
      const value = parseInt(arg, 10);
      const px = [0, 10, 13, 16, 18, 24, 32, 48][value] || value;
      box.style.fontSize = Math.min(72, Math.max(10, px)) + "px";
      return box;
    }
    case "url":
    case "img": {
      const image = tag === "img";
      const url = (!image && arg) || range.toString().trim();
      if (!safeAddress(url, image)) return;
      if (image) {
        const img = make("img");
        img.alt = arg || "";
        img.setAttribute("src", url);
        img.style.maxWidth = "100%";
        img.referrerPolicy = "no-referrer";
        return img;
      }
      const a = make("a");
      a.setAttribute("href", url);
      a.rel = "noopener noreferrer";
      return a;
    }
    case "code": {
      const code = make("code");
      code.style.whiteSpace = "pre-wrap";
      code.textContent = range.toString();
      return code;
    }
    case "quote":
    case "spoiler": {
      const fold = tag === "spoiler";
      const el = make(fold ? "details" : "blockquote");
      if (fold || arg) {
        const title = make(fold ? "summary" : "strong");
        title.textContent = arg || "展开查看";
        title.style.display = fold ? "list-item" : "block";
        el.append(title);
      }
      return el;
    }
    case "list": return make(arg === "1" ? "ol" : "ul");
    case "align": case "left": case "center": case "right": {
      const side = tag === "align" ? arg : tag;
      if (!["left", "center", "right"].includes(side)) return;
      box.style.display = "block";
      box.style.textAlign = side;
      return box;
    }
  }
}

// Match tags in rendered text so Markdown elements between tags survive intact.
export function applyBBCode(root) {
  if (!root?.textContent.includes("[")) return;
  const doc = root.ownerDocument;
  // Markdown may read two [*] list markers as a single emphasis span.
  if (/\[list(?:=1)?\]/i.test(root.textContent)) {
    for (const em of root.querySelectorAll("em")) {
      if (em.previousSibling?.textContent.endsWith("[") && em.nextSibling?.textContent.startsWith("]") &&
          em.textContent.startsWith("]") && em.textContent.endsWith("[")) {
        em.replaceWith("*", ...em.childNodes, "*");
      }
    }
    root.normalize();
  }
  const walker = doc.createTreeWalker(root, 4);
  const nodes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.data.includes("[") && !node.parentElement?.closest("pre,code,kbd,samp,a,script,style,textarea")) nodes.push(node);
  }
  const stack = [];
  for (const node of nodes) {
    let tail = node, offset = 0;
    for (const match of node.data.matchAll(tags)) {
      const tag = match[2].toLowerCase();
      const top = stack.at(-1);
      if (top?.tag === "code" && !(match[1] && tag === "code")) continue;
      if (match[1] && top?.tag !== tag) continue;
      if (tag === "*" && top?.tag !== "list") continue;
      const token = tail.splitText(match.index - offset);
      tail = token.splitText(match[0].length);
      offset = match.index + match[0].length;
      if (tag === "br") { token.replaceWith(doc.createElement("br")); continue; }
      if (tag === "*") { top.markers.push(token); continue; }
      if (!match[1]) {
        stack.push({ tag, token, arg: (match[3] || "").trim().replace(/^(["'])(.*)\1$/, "$2"), markers: [] });
        continue;
      }
      stack.pop();
      const range = doc.createRange();
      range.setStartAfter(top.token);
      range.setEndBefore(token);
      const el = wrapper(doc, tag, top.arg, range);
      if (!el) continue;
      const body = range.extractContents();
      if (tag === "list") {
        const parts = top.markers.filter(marker => body.contains(marker));
        for (const marker of parts.reverse()) {
          const part = doc.createRange();
          part.selectNodeContents(body);
          part.setStartAfter(marker);
          const li = doc.createElement("li");
          li.append(part.extractContents());
          el.prepend(li);
          marker.remove();
        }
        if (body.textContent.trim()) {
          const li = doc.createElement("li");
          li.append(body);
          el.prepend(li);
        }
      } else if (tag !== "img" && tag !== "code") el.append(body);
      range.insertNode(el);
      top.token.remove();
      token.remove();
    }
  }
}
