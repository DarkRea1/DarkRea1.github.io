const icon = document.querySelector("#site-favicon");
const home = new URL(icon.dataset.homeUrl, location.href).pathname;
const isHome = location.pathname === home || location.pathname === home + "index.html";

function updateIcon() {
  const next = isHome && !document.hidden ? icon.dataset.activeUrl : icon.dataset.idleUrl;
  if (icon.getAttribute("href") !== next) icon.setAttribute("href", next);
}

document.addEventListener("visibilitychange", updateIcon);
window.addEventListener("pageshow", updateIcon);
updateIcon();
