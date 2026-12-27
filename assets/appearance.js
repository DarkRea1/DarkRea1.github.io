import { setWallpaper } from "./wallpaper.js";
const colorPattern = /^#[a-f0-9]{6}$/i;
let playlist = [];
let shuffleOrder = [];
const audio = document.querySelector("#music-audio");
const player = document.querySelector("#music-controls");
const select = document.querySelector("#music-track");
const repeat = document.querySelector("#music-repeat");
const shuffle = document.querySelector("#music-shuffle");
const musicStatus = document.querySelector("#music-status");
const drawer = document.querySelector("#music");
const drawerHome = drawer?.parentElement;

export function glassTransparency(value) {
  return Number.isInteger(value) && value >= 0 && value <= 70 ? value : 22;
}

export function applyGlassTransparency(value) {
  document.documentElement.style.setProperty("--glass-opacity", `${100 - glassTransparency(value)}%`);
}

export function mediaUrl(address) {
  if (typeof address !== "string" || !address) return "";
  try {
    const url = new URL(address, window.location.origin);
    const rootRelative = address.startsWith("/") && !address.startsWith("//") &&
      url.origin === location.origin;
    if (url.protocol === "https:" && !url.username && !url.password &&
        (rootRelative || address.startsWith("https://"))) return url.href;
  } catch {
    return "";
  }
  return "";
}

function loadTrack(index, play = false) {
  audio.src = playlist[index].url;
  select.selectedIndex = index;
  showTrack();
  if (play) audio.play().catch(() => {
    if (audio.error || audio.src !== playlist[index]?.url) return;
    musicStatus.textContent = "请点击播放按钮继续。";
  });
}

function showTrack() {
  const index = select.selectedIndex;
  const track = playlist[index];
  if (track) musicStatus.textContent = `曲目 ${index + 1} / ${playlist.length} · ${track.title}`;
}

function playbackOrder(first) {
  shuffleOrder = playlist.map((_, index) => index);
  if (shuffle.getAttribute("aria-pressed") !== "true" || !playlist.length) return;
  shuffleOrder.splice(first, 1);
  for (let index = shuffleOrder.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [shuffleOrder[index], shuffleOrder[other]] = [shuffleOrder[other], shuffleOrder[index]];
  }
  shuffleOrder.unshift(first);
}

function advance(step, play) {
  const position = shuffleOrder.indexOf(select.selectedIndex);
  const next = (position + step + shuffleOrder.length) % shuffleOrder.length;
  loadTrack(shuffleOrder[next], play);
}

export function applyAppearance(settings, resolveMedia = mediaUrl, randomStart = false) {
  const backgrounds = (Array.isArray(settings.backgroundImages) ? settings.backgroundImages : [])
    .map((url) => resolveMedia(url))
    .filter(Boolean);
  const image = (randomStart && backgrounds[Math.floor(Math.random() * backgrounds.length)]) ||
    resolveMedia(settings.backgroundImage) || backgrounds[0];
  document.documentElement.style.setProperty("--site-background-color",
    colorPattern.test(settings.backgroundColor) ? settings.backgroundColor : "#f2f4fb");
  document.documentElement.style.setProperty("--site-background-image",
    image ? `url(${JSON.stringify(image)})` : "none");
  document.documentElement.style.setProperty("--site-background-fit",
    settings.backgroundFit === "contain" ? "contain" : "cover");
  applyGlassTransparency(settings.glassTransparency);
  setWallpaper(settings, resolveMedia);

  if (!audio) return;
  const current = playlist[select.selectedIndex]?.url;
  playlist = (Array.isArray(settings.tracks) ? settings.tracks : [])
    .map((track) => ({ title: track.title, url: resolveMedia(track.url) }))
    .filter((track) => track.url);
  select.replaceChildren(...playlist.map((track, index) => new Option(track.title, index)));
  player.hidden = !playlist.length;
  if (!playlist.length) {
    shuffleOrder = [];
    audio.removeAttribute("src");
    audio.load();
    musicStatus.textContent = "暂未添加曲目。";
    return;
  }
  const retained = playlist.findIndex((track) => track.url === current);
  const first = retained >= 0 ? retained : (randomStart ? Math.floor(Math.random() * playlist.length) : 0);
  playbackOrder(first);
  if (retained < 0) loadTrack(first);
  else {
    select.selectedIndex = retained;
    showTrack();
  }
}

export function bringMusicToFront() {
  if (!drawer?.showPopover) return;
  const dialog = [...document.querySelectorAll(".editor-panel:modal")].at(-1);
  const container = dialog || drawerHome;
  if (drawer.parentElement !== container) {
    if (drawer.matches(":popover-open")) drawer.hidePopover();
    container.append(drawer);
  }
  drawer.popover = "manual";
  if (!drawer.matches(":popover-open")) drawer.showPopover();
}

function setUpMusicDrawer() {
  const toggle = document.querySelector("#music-toggle");
  const panel = document.querySelector("#music-panel");
  const positionKey = "homepage-music-position";
  let position;
  let drag;
  let skipClick = false;
  let hovering = false;
  let openedByButton = false;
  try {
    const saved = JSON.parse(localStorage.getItem(positionKey));
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) position = saved;
  } catch {
    // Dragging also works without saved preferences.
  }

  const layout = () => {
    const { width, height } = toggle.getBoundingClientRect();
    const xLimit = Math.max(0, document.documentElement.clientWidth - width);
    const yLimit = Math.max(0, window.innerHeight - height);
    const x = Math.min(xLimit, Math.max(0, position?.x ?? 0));
    const y = Math.min(yLimit, Math.max(0, position?.y ?? yLimit / 2));
    drawer.style.left = `${x}px`;
    drawer.style.top = `${y}px`;
    drawer.style.transform = "none";
    drawer.toggleAttribute("data-open-left", x > xLimit / 2);
    drawer.toggleAttribute("data-open-up", y > yLimit / 2);
    drawer.style.setProperty("--music-panel-width", `${Math.max(x, xLimit - x)}px`);
    drawer.style.setProperty("--music-panel-height", `${Math.max(y, yLimit - y) + height}px`);
  };
  const update = () => {
    const open = !drag?.moved && (hovering || openedByButton);
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };
  drawer.addEventListener("pointerenter", (event) => {
    if (event.pointerType !== "mouse") return;
    hovering = true;
    update();
  });
  drawer.addEventListener("pointerleave", () => {
    hovering = false;
    if (!openedByButton && panel.contains(document.activeElement)) toggle.focus({ preventScroll: true });
    update();
  });
  toggle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    skipClick = false;
    const { left, top } = toggle.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left, top, moved: false };
    toggle.setPointerCapture(event.pointerId);
  });
  toggle.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      hovering = false;
      openedByButton = false;
      drawer.setAttribute("data-dragging", "");
      update();
    }
    position = { x: drag.left + dx, y: drag.top + dy };
    layout();
  });
  const finishDrag = (event) => {
    if (event.pointerId !== drag?.id) return;
    if (drag.moved) {
      skipClick = true;
      const { left, top } = toggle.getBoundingClientRect();
      position = { x: left, y: top };
      try {
        localStorage.setItem(positionKey, JSON.stringify(position));
      } catch {
        // The position stays available for the current page.
      }
    }
    drag = undefined;
    drawer.removeAttribute("data-dragging");
    update();
  };
  toggle.addEventListener("pointerup", finishDrag);
  toggle.addEventListener("lostpointercapture", finishDrag);
  toggle.addEventListener("click", (event) => {
    if (skipClick && event.detail) {
      skipClick = false;
      return;
    }
    openedByButton = !openedByButton && (hovering || panel.hidden);
    hovering = false;
    update();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!openedByButton || drawer.contains(event.target)) return;
    openedByButton = false;
    update();
  });
  drawer.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || panel.hidden) return;
    event.preventDefault();
    hovering = false;
    openedByButton = false;
    update();
    toggle.focus({ preventScroll: true });
  });
  bringMusicToFront();
  layout();
  window.addEventListener("resize", layout);
}

async function startMusic() {
  if (!audio || !playlist.length) return;
  try {
    await audio.play();
  } catch (error) {
    if (error.name !== "NotAllowedError") return;
    musicStatus.textContent = "浏览器已暂停自动播放。点击页面任意处开始播放。";
    const resume = (event) => {
      if (!event.isTrusted) return;
      document.removeEventListener("click", resume);
      if (!audio.paused || event.target === audio || !playlist.length) return;
      audio.play().catch(() => {
        if (!audio.error) musicStatus.textContent = "请点击播放器的播放键继续。";
      });
    };
    document.addEventListener("click", resume);
  }
}

if (audio) {
  setUpMusicDrawer();
  const storedVolume = "homepage-music-volume";
  try {
    const value = localStorage.getItem(storedVolume);
    const volume = Number(value);
    if (value !== null && volume >= 0 && volume <= 1) audio.volume = volume;
  } catch {
    // Playback also works when browser preferences are unavailable.
  }
  audio.addEventListener("volumechange", () => {
    try {
      localStorage.setItem(storedVolume, String(audio.volume));
    } catch {
      // Keep the volume for this page.
    }
  });
  document.querySelector("#previous-track").addEventListener("click", () => advance(-1, !audio.paused));
  document.querySelector("#next-track").addEventListener("click", () => advance(1, !audio.paused));
  select.addEventListener("change", () => {
    playbackOrder(select.selectedIndex);
    loadTrack(select.selectedIndex, !audio.paused);
  });
  shuffle.addEventListener("click", () => {
    const enabled = shuffle.getAttribute("aria-pressed") !== "true";
    shuffle.setAttribute("aria-pressed", String(enabled));
    playbackOrder(select.selectedIndex);
  });
  repeat.addEventListener("change", () => { audio.loop = repeat.value === "one"; });
  audio.addEventListener("ended", () => {
    const position = shuffleOrder.indexOf(select.selectedIndex);
    if (playlist.length && (position < shuffleOrder.length - 1 || repeat.value === "all")) {
      advance(1, true);
    }
  });
  audio.addEventListener("playing", showTrack);
  audio.addEventListener("error", () => {
    const track = playlist[select.selectedIndex];
    if (track) musicStatus.textContent = `无法播放《${track.title}》。请检查音频直链或试试下一首。`;
  });
}

export const appearanceReady = fetch(new URL("./site-appearance.json", import.meta.url))
  .then((response) => {
    if (!response.ok) throw new Error();
    return response.json();
  })
  .then((settings) => {
    applyAppearance(settings, mediaUrl, true);
    startMusic();
  })
  .catch(() => {
    if (musicStatus) musicStatus.textContent = "播放列表暂时无法加载。";
  });

// Move the reflection without shifting the card or its text.
const glassMotion = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (prefers-reduced-transparency: no-preference)");
let activeSurface, glintFrame;
function resetGlint() {
  cancelAnimationFrame(glintFrame);
  activeSurface?.style.removeProperty("--glint-x");
  activeSurface?.style.removeProperty("--glint-y");
  activeSurface = null;
}
document.addEventListener("pointermove", (event) => {
  if (!glassMotion.matches || event.pointerType !== "mouse") return;
  const surface = event.target.closest(".home-header, .home-grid > section");
  if (surface !== activeSurface) resetGlint();
  if (!surface) return;
  activeSurface = surface;
  cancelAnimationFrame(glintFrame);
  glintFrame = requestAnimationFrame(() => {
    const bounds = surface.getBoundingClientRect();
    surface.style.setProperty("--glint-x", (event.clientX - bounds.left) + "px");
    surface.style.setProperty("--glint-y", (event.clientY - bounds.top) + "px");
  });
});
document.addEventListener("pointerleave", resetGlint);
glassMotion.addEventListener("change", resetGlint);
