// Read data only. Never inject the uploaded document or evaluate its scripts.
export function importWallpaper(html) {
  const start = html.indexOf("const rig=");
  const split = html.indexOf(",images=", start);
  const end = html.indexOf(";const c=", split);
  try {
    if (start < 0 || split < 0 || end < 0) throw new Error();
    const data = {
      rig: JSON.parse(html.slice(start + 10, split)),
      images: JSON.parse(html.slice(split + 8, end)),
    };
    validateRig(data);
    return new Blob([JSON.stringify(data)], { type: "application/octet-stream" });
  } catch {
    throw new Error("仅支持与「洋灰 · 山风」同格式、内嵌 PNG 图层和 idle 动画的 HTML。");
  }
}

function validateRig({rig, images}) {
  const layers = Object.values(images);
  if (!rig.animations?.idle?.bones || !rig.skins?.[0]?.attachments ||
      !rig.bones?.length || rig.bones.length > 256 || !rig.slots?.length || rig.slots.length > 256 ||
      !layers.length || layers.length > 128 || layers.some(src => !src.startsWith("data:image/png;base64,"))) {
    throw new Error("动态壁纸格式无效。");
  }
}

function sample(frames, key, time) {
  if (!frames?.length) return 0;
  let i = 0;
  while (i + 1 < frames.length && frames[i + 1].time <= time) i++;
  const a = frames[i], b = frames[i + 1];
  const v = a[key] || 0;
  if (!b) return v;
  const start = a.time || 0;
  return v + ((b[key] || 0) - v) * Math.max(0, (time - start) / (b.time - start));
}

let active;
export function setWallpaper(settings, resolve) {
  const path = settings.wallpaper;
  const url = /^\/assets\/wallpapers\/[a-z0-9-]+\.rig$/.test(path) && resolve(path);
  if (active && active.url === url) {
    active.settings = settings;
    return;
  }
  active?.stop();
  active = null;
  if (!url) return;
  const controller = new AbortController();
  const canvas = document.createElement("canvas");
  canvas.id = "live-wallpaper";
  canvas.setAttribute("aria-hidden", "true");
  let frame;
  const state = active = {
    url, settings,
    stop() {
      controller.abort();
      cancelAnimationFrame(frame);
      canvas.remove();
    },
  };
  function fail() {
    if (active !== state) return;
    state.stop();
    active = null;
    document.dispatchEvent(new Event("wallpaper-error"));
  }

  async function load() {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error();
    const data = await response.json();
    validateRig(data);
    const {rig, images} = data;
    const anim = rig.animations.idle;
    await Promise.all(Object.entries(images).map(async ([key, src]) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      images[key] = image;
    }));
    if (controller.signal.aborted) return;
    const g = canvas.getContext("2d");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let mx = 0, my = 0, dx = 0, dy = 0, last = -100, t = 0;
    const events = { signal: controller.signal };
    window.addEventListener("pointermove", event => {
      mx = event.clientX / innerWidth - .5;
      my = event.clientY / innerHeight - .5;
    }, events);
    function draw(now) {
      const options = state.settings;
      const dt = Math.min(.08, (now - last) / 1000);
      last = now;
      t += dt;
      const ratio = Math.min(devicePixelRatio, 2560 / Math.max(innerWidth, innerHeight));
      const w = Math.round(innerWidth * ratio), h = Math.round(innerHeight * ratio);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      g.resetTransform();
      g.clearRect(0, 0, w, h);
      const scale = Math.max(w / 2304, h / 1296);
      const strength = (options.motion ?? 100) / 100;
      const follow = options.follow !== false && !reduced.matches;
      dx += ((follow ? mx : 0) - dx) * dt * 4;
      dy += ((follow ? my : 0) - dy) * dt * 4;
      const origin = new DOMMatrix().translate(w/2, h/2).scale(scale).translate(-dx*15, -dy*12);
      const poses = new Map();
      const u = t % 12;
      for (const b of rig.bones) {
        const a = anim.bones[b.name] || {};
        poses.set(b.name, (poses.get(b.parent) || origin)
          .translate(b.x + sample(a.translate, "x", u)*strength, -b.y - sample(a.translate, "y", u)*strength)
          .rotate(-b.rotation - sample(a.rotate, "value", u)*strength));
      }
      for (const slot of rig.slots) {
        let name = slot.attachment;
        for (const key of anim.slots?.[slot.name]?.attachment || []) if (key.time <= u) name = key.name;
        if (!name) continue;
        const a = rig.skins[0].attachments[slot.name][name];
        g.setTransform(poses.get(slot.bone));
        g.drawImage(images[a.path], a.x - a.width/2, -a.y - a.height/2);
      }
      g.setTransform(origin);
      const light = g.createRadialGradient(-90,-530,2,-90,-530,680);
      light.addColorStop(0, "rgba(255,249,211," + (.14+.065*Math.sin(t*1.12)) + ")");
      light.addColorStop(1, "rgba(255,245,215,0)");
      g.fillStyle = light;
      g.fillRect(-900,-720,1800,1440);
      if (options.dust !== false) for (let i=0; i<115; i++) {
        const x = (i*397+t*(18+i%31))%2530-1265, y = (i*191+1500-t*(5+i%13)%1500)%1500-750;
        g.fillStyle = "rgba(255,250,224," + (.31+.29*Math.sin(i+t*1.31)) + ")";
        g.beginPath();
        g.ellipse(x-dx*30,y+19*Math.sin(t+i),1+i%5,1+i%2,t*.65+i,0,7);
        g.fill();
      }
    }
    function tick(now) {
      try {
        if (now - last >= 31 || reduced.matches) draw(now);
        if (!reduced.matches && !document.hidden) frame = requestAnimationFrame(tick);
      } catch { fail(); }
    }
    function restart() {
      cancelAnimationFrame(frame);
      if (!document.hidden) frame = requestAnimationFrame(tick);
    }
    window.addEventListener("resize", restart, events);
    document.addEventListener("visibilitychange", restart, events);
    reduced.addEventListener("change", restart, events);
    document.body.prepend(canvas);
    restart();
  }
  load().catch(fail);
}
