// Store x and width relative to the board, but keep vertical distances in CSS pixels.
const clamp = (value, low, high) => Math.max(low, Math.min(high, Math.round(value)));
const limit = 10000;

export function startLayout(board, draft, render, message, actions) {
  const media = matchMedia("(max-width: 700px)");
  const models = [draft, ...draft.modules];
  const selector = document.createElement("select");
  selector.setAttribute("aria-label", "选择区块");
  models.forEach((model, i) => selector.add(new Option(i ? model.title || "新模块" : "主页信息", i)));
  const reset = document.createElement("button");
  reset.type = "button";
  reset.textContent = "恢复自动排版";
  actions.append(selector, reset);
  let device, cards, boxes, frames = [], active = 0;
  const name = () => device === "mobile" ? "手机" : "桌面";

  function select(index) {
    active = index;
    selector.selectedIndex = index;
    frames.forEach((frame, i) => {
      frame.classList.toggle("selected", i === index);
      cards[i].classList.toggle("selected-card", i === index);
    });
    const box = boxes[index], width = board.clientWidth;
    message.textContent = name() + " · " + Math.round(box.w * width / limit) + " × " + box.h +
      (box.w === limit ? " px · 先拉右下角缩窄再横移" : " px · 拖动移位，右下角缩放");
  }

  function position(index) {
    const { x, y, w, h } = boxes[index];
    for (const node of [cards[index], frames[index]]) {
      node.classList.add("placed");
      node.style.setProperty("--left", x / 100 + "%");
      node.style.setProperty("--top", y + "px");
      node.style.setProperty("--width", w / 100 + "%");
      node.style.setProperty("--height", h + "px");
    }
  }

  const guides = document.createElement("div");
  guides.className = "layout-guides";
  guides.setAttribute("aria-hidden", "true");

  // Compare in model units so aligned edges stay identical after publishing.
  function snapAxis(value, offsets, targets, min, max, radius, vertical) {
    const raw = clamp(value, min, max);
    let result = raw, distance = Infinity;
    for (const offset of offsets) {
      for (const target of targets) {
        const candidate = target - offset;
        const gap = Math.abs(candidate - raw);
        if (candidate >= min && candidate <= max && gap <= radius && gap < distance) {
          result = candidate;
          distance = gap;
        }
      }
    }
    for (const offset of offsets) {
      const edge = result + offset;
      if (!targets.has(edge)) continue;
      const line = document.createElement("i");
      line.className = vertical ? "vertical" : "horizontal";
      if (vertical) line.style.left = edge / 100 + "%";
      else line.style.top = edge + "px";
      guides.append(line);
    }
    return result;
  }

  function adjust(index, start, dx, dy, resize, pointer = false, bypass = false) {
    const width = board.clientWidth;
    const delta = Math.round(dx / width * limit);
    const box = boxes[index];
    const xs = new Set(), ys = new Set();
    guides.replaceChildren();
    if (pointer && !bypass) {
      xs.add(0).add(limit);
      ys.add(0).add(window.innerHeight);
      boxes.forEach(({x, y, w, h}, i) => {
        if (i === index) return;
        xs.add(x).add(x + w);
        ys.add(y).add(y + h);
      });
    }
    const radiusX = dx ? 8 * limit / width : 0;
    const radiusY = dy ? 8 : 0;
    if (resize) {
      const max = limit - box.x;
      const min = Math.min(max, Math.max(1000, Math.ceil(160 / width * limit)));
      box.w = snapAxis(start.w + delta, [box.x], xs, min, max, radiusX, true);
      box.h = snapAxis(start.h + dy, [box.y], ys, 96, 8000, radiusY, false);
    } else {
      box.x = snapAxis(start.x + delta, [0, box.w], xs, 0, limit - box.w, radiusX, true);
      box.y = snapAxis(start.y + dy, [0, box.h], ys, 0, 100000, radiusY, false);
    }
    models.forEach((model, i) => {
      model.layout ||= {};
      model.layout[device] = boxes[i];
    });
    position(index);
    select(index);
  }

  function makeFrame(index) {
    const frame = document.createElement("div");
    frame.className = "layout-frame";
    const title = selector.options[index].text;
    const move = document.createElement("button");
    const resize = document.createElement("button");
    for (const handle of [move, resize]) {
      const sizing = handle === resize;
      handle.type = "button";
      handle.className = sizing ? "layout-size" : "layout-move";
      handle.setAttribute("aria-label", (sizing ? "缩放" : "移动") + title);
      handle.title = (sizing ? "调整宽高" : "移动区块") + " · 可用方向键，Shift 加速，Alt 拖动暂停吸附";
      handle.textContent = sizing ? "⤡" : "⠿ " + title;
      handle.onfocus = () => select(index);
      handle.onkeydown = event => {
        const direction = {ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[event.key];
        if (!direction) return;
        event.preventDefault();
        const step = event.shiftKey ? 20 : 1;
        adjust(index, boxes[index], direction[0]*step, direction[1]*step, sizing);
      };
      frame.append(handle);
    }
    frame.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0) return;
      // Leave card bodies available for vertical swipes on edge-to-edge layouts.
      if (event.pointerType === "touch" && event.target === frame && media.matches) return;
      event.preventDefault();
      select(index);
      const sizing = event.target === resize;
      const origin = {...boxes[index]};
      const startX = event.pageX, startY = event.pageY;
      const id = event.pointerId;
      frame.setPointerCapture(id);
      frame.classList.add("adjusting");
      frame.onpointermove = e => {
        if (e.pointerId !== id) return;
        if (e.clientY > innerHeight - 32) window.scrollBy(0, 14);
        else if (e.clientY < 70) window.scrollBy(0, -14);
        adjust(index, origin, e.pageX - startX, e.pageY - startY, sizing, true, e.altKey);
      };
      frame.onlostpointercapture = () => {
        guides.replaceChildren();
        frame.onpointermove = null;
        frame.classList.remove("adjusting");
      };
    };
    board.append(frame);
    return frame;
  }

  function clear() {
    guides.replaceChildren();
    guides.remove();
    for (const frame of frames) frame.remove();
    for (const card of cards || []) card.classList.remove("selected-card");
    board.classList.remove("laying-out");
  }

  function load() {
    clear();
    device = media.matches ? "mobile" : "desktop";
    render(draft, true);
    cards = [...board.querySelectorAll(".home-header, .home-grid > section")];
    // Measure the centered cards first, then map them to the full viewport.
    const rect = board.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const inset = device === "desktop" && !board.classList.contains("free-board")
      ? parseFloat(getComputedStyle(document.body).marginTop) || 0 : 0;
    boxes = cards.map((card, i) => {
      const saved = models[i].layout?.[device];
      if (saved) return {...saved};
      const r = card.getBoundingClientRect();
      const w = clamp(r.width / width * limit, 1000, limit);
      return { x: clamp(r.left / width * limit, 0, limit - w),
        y: clamp(r.top - rect.top + inset, 0, 100000), w, h: clamp(Math.ceil(r.height), 96, 8000) };
    });
    board.classList.add("free-board", "laying-out");
    board.append(guides);
    frames = cards.map((_, i) => makeFrame(i));
    cards.forEach((_, i) => position(i));
    select(active);
  }

  reset.onclick = () => {
    if (!confirm("恢复" + name() + "端自动排版？其他尺寸的布局会保留。")) return;
    for (const model of models) if (model.layout) delete model.layout[device];
    load();
  };
  selector.onchange = () => {
    select(selector.selectedIndex);
    frames[active].scrollIntoView({block:"center"});
  };
  media.addEventListener("change", load);
  load();
  return () => {
    media.removeEventListener("change", load);
    selector.remove();
    reset.remove();
    clear();
  };
}
