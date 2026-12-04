const colorPattern = /^#[a-f0-9]{6}$/i;
let playlist = [];
const audio = document.querySelector("#music-audio");
const player = document.querySelector("#music-controls");
const select = document.querySelector("#music-track");
const repeat = document.querySelector("#music-repeat");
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

function advance(step, play) {
  const index = (select.selectedIndex + step + playlist.length) % playlist.length;
  loadTrack(index, play);
}

export function applyAppearance(settings) {
  const image = mediaUrl(settings.backgroundImage);
  document.documentElement.style.setProperty("--site-background-color",
    colorPattern.test(settings.backgroundColor) ? settings.backgroundColor : "#f2f4fb");
  document.documentElement.style.setProperty("--site-background-image",
    image ? `url(${JSON.stringify(image)})` : "none");

  if (!audio) return;
  const current = playlist[select.selectedIndex]?.url;
  playlist = (Array.isArray(settings.tracks) ? settings.tracks : [])
    .map((track) => ({ title: track.title, url: mediaUrl(track.url) }))
    .filter((track) => track.url);
  select.replaceChildren(...playlist.map((track, index) => new Option(track.title, index)));
  player.hidden = !playlist.length;
  if (!playlist.length) {
    audio.removeAttribute("src");
    audio.load();
    musicStatus.textContent = "暂未添加曲目。";
    return;
  }
  const retained = playlist.findIndex((track) => track.url === current);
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
  select.addEventListener("change", () => loadTrack(select.selectedIndex, !audio.paused));
  repeat.addEventListener("change", () => { audio.loop = repeat.value === "one"; });
  audio.addEventListener("ended", () => {
    if (playlist.length && (select.selectedIndex < playlist.length - 1 || repeat.value === "all")) {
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
