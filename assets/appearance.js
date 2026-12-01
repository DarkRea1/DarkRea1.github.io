const colorPattern = /^#[a-f0-9]{6}$/i;
let playlist = [];
const audio = document.querySelector("#music-audio");
const player = document.querySelector("#music-controls");
const select = document.querySelector("#music-track");
const musicStatus = document.querySelector("#music-status");

function mediaUrl(address) {
  if (!address) return "";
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
  musicStatus.textContent = "";
  if (play) audio.play().catch(() => {
    if (audio.error) return;
    musicStatus.textContent = "请点击播放按钮继续。";
  });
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
  else select.selectedIndex = retained;
  musicStatus.textContent = "";
}

if (audio) {
  document.querySelector("#previous-track").addEventListener("click", () => advance(-1, !audio.paused));
  document.querySelector("#next-track").addEventListener("click", () => advance(1, !audio.paused));
  select.addEventListener("change", () => loadTrack(select.selectedIndex, !audio.paused));
  audio.addEventListener("ended", () => {
    if (select.selectedIndex < playlist.length - 1) advance(1, true);
  });
  audio.addEventListener("error", () => {
    if (!player.hidden) musicStatus.textContent = "无法播放这首曲目。请检查音频地址。";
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
