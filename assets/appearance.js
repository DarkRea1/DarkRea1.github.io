const colorPattern = /^#[a-f0-9]{6}$/i;
let playlist = [];
let shuffleOrder = [];
const audio = document.querySelector("#music-audio");
const player = document.querySelector("#music-controls");
const select = document.querySelector("#music-track");
const repeat = document.querySelector("#music-repeat");
const shuffle = document.querySelector("#music-shuffle");
const musicStatus = document.querySelector("#music-status");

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

export function applyAppearance(settings, resolveMedia = mediaUrl) {
  const image = resolveMedia(settings.backgroundImage);
  document.documentElement.style.setProperty("--site-background-color",
    colorPattern.test(settings.backgroundColor) ? settings.backgroundColor : "#f2f4fb");
  document.documentElement.style.setProperty("--site-background-image",
    image ? `url(${JSON.stringify(image)})` : "none");
  document.documentElement.style.setProperty("--site-background-fit",
    settings.backgroundFit === "contain" ? "contain" : "cover");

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
  playbackOrder(Math.max(retained, 0));
  if (retained < 0) loadTrack(0);
  else {
    select.selectedIndex = retained;
    showTrack();
  }
}

if (audio) {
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
  .then(applyAppearance)
  .catch(() => {
    if (musicStatus) musicStatus.textContent = "播放列表暂时无法加载。";
  });
