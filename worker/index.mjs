export { Traffic } from "./traffic.mjs";
import { noteHomeVisibility } from "../assets/markdown-editing.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const noteName = /^[a-z0-9][a-z0-9-]{0,79}$/;
const version = /^[a-f0-9]{40}$/;
const appearancePath = "assets/site-appearance.json";
const homepagePath = "_data/homepage.json";
const maxNoteSize = 256 * 1024;
const mediaTypes = {
  wallpaper: { folder: "wallpapers", limit: 12 * 1024 * 1024, extensions: /^rig$/i },
  image: { folder: "backgrounds", limit: 8 * 1024 * 1024, extensions: /^(avif|gif|jpe?g|png|webp)$/i },
  audio: { folder: "music", limit: 16 * 1024 * 1024, extensions: /^(flac|m4a|mp3|ogg|opus|wav)$/i },
};

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function base64(bytes) {
  const parts = [];
  // Use a multiple of three so only the last chunk has base64 padding.
  const chunkSize = 12 * 1024;
  for (let start = 0; start < bytes.length; start += chunkSize) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(start, start + chunkSize))));
  }
  return parts.join("");
}

async function derivePassword(bytes, salt) {
  const key = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", salt: encoder.encode(salt), iterations: 100000, hash: "SHA-256",
  }, key, 256);
  return base64(new Uint8Array(bits));
}

async function hasPassword(request, password, record) {
  const credential = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9+/=]{1,1024})$/);
  if (!credential) return false;

  let provided;
  try {
    provided = Uint8Array.from(atob(credential[1]), (character) => character.charCodeAt(0));
  } catch {
    return false;
  }
  if (!provided.length) return false;

  if (record) {
    const key = await derivePassword(provided, record.salt);
    return mac(key, "admin-login", record.verifier);
  }

  const options = { name: "HMAC", hash: "SHA-256" };
  const [knownKey, providedKey] = await Promise.all([
    crypto.subtle.importKey("raw", encoder.encode(password), options, false, ["verify"]),
    crypto.subtle.importKey("raw", provided, options, false, ["sign"]),
  ]);
  const challenge = encoder.encode("homepage-editor");
  const signature = await crypto.subtle.sign("HMAC", providedKey, challenge);
  return crypto.subtle.verify("HMAC", knownKey, signature, challenge);
}

// Serialize password checks and rotations against the same stored verifier.
export class AdminAuth {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const record = await this.ctx.storage.get("credential");
      if (!await hasPassword(request, this.env.ADMIN_PASSWORD, record)) {
        return new Response(null, { status: 401 });
      }
      if (request.method === "PUT") {
        const password = await request.text();
        const salt = crypto.randomUUID();
        const key = await derivePassword(encoder.encode(password), salt);
        const verifier = await mac(key, "admin-login");
        await this.ctx.storage.put("credential", { salt, verifier });
      }
      return new Response(null, { status: 204 });
    });
  }
}

async function authenticate(request, env, change) {
  const auth = request.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return false;
  const object = env.ADMIN_AUTH.get(env.ADMIN_AUTH.idFromName("administrator"));
  const result = await object.fetch("https://internal/admin", {
    method: change ? "PUT" : "GET", headers: { Authorization: auth }, body: change,
  });
  return result.status === 204;
}

async function github(env, path, { method = "GET", body, query = "" } = {}) {
  const response = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/${path}${query}`, {
    method,
    // Inspect redirects without forwarding the GitHub token.
    redirect: "manual",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN.trim()}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "darkrea1-homepage-editor",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const requestId = response.headers.get("x-github-request-id");
    console.warn("[editor-github]", {
      method,
      status: response.status,
      requestId: requestId && /^[a-f0-9:]+$/i.test(requestId) ? requestId : undefined,
    });
    if (response.status === 401) {
      throw new RequestError(502, "GitHub 拒绝了令牌（401）。请在 Cloudflare 更新有效的 GITHUB_TOKEN，再用主页密码重试。");
    }
    if (response.status === 429 || (response.status === 403 &&
        (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after")))) {
      throw new RequestError(429, "GitHub 暂时限制了请求（429/403）。请稍后重试，当前草稿会保留。");
    }
    if (response.status === 403) {
      const action = method === "PUT"
        ? "请确认令牌有 Contents: Read and write，且主分支允许提交。"
        : "请确认细粒度令牌已授权此仓库，并有 Contents 读取权限。";
      throw new RequestError(502, "GitHub 拒绝了仓库访问（403）。" + action);
    }
    if (response.status === 404) {
      throw new RequestError(404, "GitHub 找不到文件或当前令牌无法访问（404）。请确认仓库、分支和令牌授权范围。");
    }
    if (response.status === 409 || response.status === 422) {
      throw new RequestError(409, "保存冲突或分支规则拒绝了提交。请保留当前草稿，重新读取文件后再试。");
    }
    throw new RequestError(502, `GitHub 请求失败（HTTP ${response.status}）。请稍后重试或查看 Worker 的 [editor-github] 日志。`);
  }
  return response.json();
}

function getContents(env, path) {
  return github(env, `contents/${path}`, { query: `?ref=${encodeURIComponent(env.GITHUB_BRANCH)}` });
}

async function readFile(env, path) {
  const file = await getContents(env, path);
  if (file.type !== "file" || file.encoding !== "base64") {
    throw new RequestError(422, "文件无法在网页编辑。");
  }
  return {
    sha: file.sha,
    content: decoder.decode(Uint8Array.from(atob(file.content), (character) => character.charCodeAt(0))),
  };
}

async function writeFile(env, path, content, sha, message) {
  if (sha !== null && (typeof sha !== "string" || !version.test(sha))) {
    throw new RequestError(400, "文件版本无效。");
  }
  const result = await github(env, `contents/${path}`, {
    method: "PUT",
    body: {
      branch: env.GITHUB_BRANCH,
      content: base64(typeof content === "string" ? encoder.encode(content) : content),
      message,
      ...(sha === null ? {} : { sha }),
    },
  });
  return { sha: result.content.sha, commit: result.commit.html_url };
}

async function readBytes(request, limit) {
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, "缺少请求内容。");

  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new RequestError(413, "内容过长。");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

async function readJson(request, limit) {
  const bytes = await readBytes(request, limit);
  try {
    const data = JSON.parse(decoder.decode(bytes));
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new RequestError(400, "请求格式不正确。");
  }
}

function mediaEntry(path) {
  const name = path.split("/").at(-1);
  return { name, url: "/" + path.split("/").map(encodeURIComponent).join("/") };
}

async function listMedia(env) {
  const { tree, truncated } = await github(env, `git/trees/${encodeURIComponent(env.GITHUB_BRANCH)}`, {
    query: "?recursive=1",
  });
  const media = { wallpaper: [], image: [], audio: [], truncated };
  for (const entry of tree) {
    const components = entry.path.split("/");
    const published = components.length === 1 || ["assets", "images", "music", "audio"].includes(components[0]);
    if (entry.type !== "blob" || entry.mode === "120000" || !entry.size ||
        !published || components.some((part) => /^[._]/.test(part))) continue;
    const extension = components.at(-1).match(/\.([a-z0-9]+)$/i)?.[1];
    if (!extension) continue;
    for (const [kind, config] of Object.entries(mediaTypes)) {
      if (config.extensions.test(extension)) media[kind].push(mediaEntry(entry.path));
    }
  }
  return media;
}

function hasMediaSignature(bytes, extension) {
  const prefix = (text, offset = 0) => [...text].every((letter, index) => letter.charCodeAt(0) === bytes[offset + index]);
  switch (extension) {
    case "avif": return prefix("ftyp", 4) && (prefix("avif", 8) || prefix("avis", 8));
    case "gif": return prefix("GIF87a") || prefix("GIF89a");
    case "jpg":
    case "jpeg": return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    case "png": return bytes[0] === 137 && prefix("PNG\r\n\x1a\n", 1);
    case "webp": return prefix("RIFF") && prefix("WEBP", 8);
    case "flac": return prefix("fLaC");
    case "m4a": return prefix("ftyp", 4);
    case "mp3": return prefix("ID3") || (bytes.length > 3 && bytes[0] === 255 && (bytes[1] & 224) === 224);
    case "ogg":
    case "opus": return prefix("OggS");
    case "wav": return prefix("RIFF") && prefix("WAVE", 8);
    default: return false;
  }
}

async function uploadMedia(request, env, kind, name) {
  const config = mediaTypes[kind];
  const extension = name?.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
  if (!extension || !config.extensions.test(extension) || name.length > 255) {
    throw new RequestError(400, "请选择受支持的图片或音频文件。");
  }
  const bytes = await readBytes(request, config.limit);
  if (kind === "wallpaper") {
    if (!decoder.decode(bytes.subarray(0, 8)).startsWith('{"rig":{')) {
      throw new RequestError(422, "壁纸数据无效。");
    }
  } else if (!hasMediaSignature(bytes, extension)) {
    throw new RequestError(422, "文件内容与图片或音频格式不符。");
  }
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const identifier = [...hash.slice(0, 12)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const stem = name.slice(0, -(extension.length + 1)).toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").slice(0, 48).replace(/^-+|-+$/g, "") || kind;
  const path = `assets/${config.folder}/${stem}-${identifier}.${extension}`;
  try {
    await writeFile(env, path, bytes, null, `Upload ${kind}: ${stem}`);
  } catch (error) {
    if (!(error instanceof RequestError) || error.status !== 409) throw error;
    const existing = await getContents(env, path).catch(() => null);
    if (existing?.type !== "file" || existing.size !== bytes.length) throw error;
  }
  return { ...mediaEntry(path), name };
}

function validateMediaUrl(value, origin, optional = false) {
  if (typeof value !== "string" || value.length > 2048) {
    throw new RequestError(400, "媒体地址无效。");
  }
  const address = value.trim();
  if (!address && optional) return "";
  try {
    const url = new URL(address, origin);
    const rootRelative = address.startsWith("/") && !address.startsWith("//") && url.origin === origin;
    if (url.protocol === "https:" && !url.username && !url.password &&
        (rootRelative || address.startsWith("https://"))) return address;
  } catch {
    // Report invalid URLs consistently.
  }
  throw new RequestError(400, "媒体地址须使用 HTTPS 或以 / 开头的站内路径。");
}

function validateAppearance(settings, origin) {
  if (!settings || typeof settings.backgroundColor !== "string" ||
      !/^#[a-f0-9]{6}$/i.test(settings.backgroundColor) ||
      !Array.isArray(settings.tracks) || settings.tracks.length > 20) {
    throw new RequestError(400, "请选择有效的背景色，曲目最多可添加 20 首。");
  }
  const backgroundImages = settings.backgroundImages === undefined ? [] : settings.backgroundImages;
  if (!Array.isArray(backgroundImages) || backgroundImages.length > 30) {
    throw new RequestError(400, "随机背景最多可添加 30 张图片。");
  }
  return {
    wallpaper: typeof settings.wallpaper === "string" && /^\/assets\/wallpapers\/[a-z0-9-]+\.rig$/.test(settings.wallpaper) ? settings.wallpaper : "",
    motion: Number.isInteger(settings.motion) && settings.motion >= 0 && settings.motion <= 150 ? settings.motion : 100,
    dust: settings.dust !== false,
    follow: settings.follow !== false,
    backgroundColor: settings.backgroundColor,
    backgroundImage: validateMediaUrl(settings.backgroundImage, origin, true),
    backgroundImages: [...new Set(backgroundImages.map((url) => validateMediaUrl(url, origin)))],
    backgroundFit: settings.backgroundFit === "contain" ? "contain" : "cover",
    glassTransparency: Number.isInteger(settings.glassTransparency) && settings.glassTransparency >= 0 &&
      settings.glassTransparency <= 70 ? settings.glassTransparency : 22,
    tracks: settings.tracks.map((track) => {
      if (typeof track?.title !== "string" || !track.title.trim() || track.title.length > 120) {
        throw new RequestError(400, "请输入曲名，长度最多 120 字符。");
      }
      return { title: track.title.trim(), url: validateMediaUrl(track.url, origin) };
    }),
  };
}

function homepageText(value, limit, label, required = false) {
  const text = typeof value === "string" ? value.trim() : null;
  if (text === null || text.length > limit || (required && !text)) {
    throw new RequestError(400, `${label}格式不正确，最多 ${limit} 个字符。`);
  }
  return text;
}

function homepageLink(value, origin, label, allowRelative = false) {
  const address = homepageText(value, 2048, label);
  if (!address) return "";
  try {
    const url = new URL(address, origin);
    const relative = allowRelative && address.startsWith("/") && !address.startsWith("//") && url.origin === origin;
    if (url.protocol === "https:" && !url.username && !url.password &&
        (relative || address.startsWith("https://"))) return address;
  } catch {
    // Return a field-specific message for an invalid URL.
  }
  throw new RequestError(400, `${label}请填写有效的 HTTPS 链接${allowRelative ? "或站内路径" : ""}。`);
}

function visibilityOf(item) {
  const level = item.visibility ?? (item.hidden ? "admin" : "public");
  if (!["public", "guest", "admin"].includes(level)) throw new RequestError(400, "请选择可见范围。");
  return level;
}

function validateLayout(value) {
  const result = {};
  for (const device of ["desktop", "mobile"]) {
    if (!value?.[device]) continue;
    const { x, y, w, h } = value[device];
    // Horizontal units are hundredths of the available width in percent.
    if (![x, y, w, h].every(Number.isInteger) || x < 0 || y < 0 || y > 100000 ||
        w < 1000 || x + w > 10000 || h < 96 || h > 8000) {
      throw new RequestError(400, "区块尺寸或位置超出范围，请调整布局。");
    }
    result[device] = { x, y, w, h };
  }
  return result;
}

function validateHomepage(settings, origin) {
  if (!Array.isArray(settings?.modules) || settings.modules.length > 24) {
    throw new RequestError(400, "请刷新页面，主页最多可添加 24 个模块。");
  }
  return {
    layout: {
      ...validateLayout(settings.layout),
      ...(["hexo", "hugo", "docs"].includes(settings.layout?.preset) ? {preset: settings.layout.preset} : {}),
    },
    title: homepageText(settings.title, 80, "主页名称", true),
    intro: homepageText(settings.intro, 240, "个人简介"),
    githubUrl: homepageLink(settings.githubUrl, origin, "GitHub 链接"),
    modules: settings.modules.map((block) => {
      if (!Array.isArray(block?.items) || block.items.length > 100) {
        throw new RequestError(400, "每个模块最多可手动添加 100 个条目。");
      }
      return {
        title: homepageText(block.title, 80, "模块名称", true),
        autoNotes: block.autoNotes === true,
        ...(block.type === "stats" ? {type:"stats"} : {}),
        layout: validateLayout(block.layout),
        wide: block.wide === true,
        items: block.items.map((item) => {
          const note = item?.note ?? "";
          if (typeof note !== "string" || (note && !noteName.test(note))) {
            throw new RequestError(400, "Markdown 文件名无效。");
          }
          return {
            title: homepageText(item?.title, 120, "条目标题", !note),
            description: homepageText(item?.description, 360, "条目简介"),
            url: note ? "" : homepageLink(item?.url, origin, "条目链接", true),
            note,
            visibility: visibilityOf(item),
            hidden: visibilityOf(item) !== "public",
          };
        }),
      };
    }),
  };
}

async function handle(request, env) {
  const { pathname, searchParams } = new URL(request.url);
  if (pathname === "/media" && request.method === "GET") return listMedia(env);
  const mediaUpload = pathname.match(/^\/media\/(image|audio|wallpaper)$/);
  if (mediaUpload && request.method === "PUT") {
    return uploadMedia(request, env, mediaUpload[1], searchParams.get("name"));
  }
  if (pathname === "/notes" && request.method === "GET") {
    const files = await getContents(env, "_notes");
    return { notes: files.filter((file) => file.type === "file" && file.name.endsWith(".md"))
      .map((file) => file.name.slice(0, -3))
      .filter((name) => noteName.test(name)).sort() };
  }

  const match = pathname.match(/^\/notes\/([^/]+)$/);
  if (match && noteName.test(match[1])) {
    const path = `_notes/${match[1]}.md`;
    if (request.method === "GET") return readFile(env, path);
    if (request.method === "PUT") {
      const { content, sha } = await readJson(request, maxNoteSize * 6 + 512);
      const frontMatter = typeof content === "string"
        ? content.match(/^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?\n/m)
        : null;
      if (frontMatter?.index !== 0 || encoder.encode(content).length > maxNoteSize ||
          !/^title:[ \t]*[^ \t\r\n][^\r\n]*$/m.test(frontMatter[1])) {
        throw new RequestError(400, "笔记须以包含 title 的 YAML 头部开头，且不得超过 256 KiB。");
      }
      if (!noteHomeVisibility(content)) throw new RequestError(400, "请重新选择笔记可见范围。");
      return writeFile(env, path, content, sha, `${sha === null ? "Add" : "Edit"} note: ${match[1]}`);
    }
  }

  if (pathname === "/appearance") {
    if (request.method === "GET") {
      const { content, sha } = await readFile(env, appearancePath);
      return {
        settings: JSON.parse(content), sha, supportsBackgroundFit: true, supportsMediaLibrary: true,
        supportsGlassTransparency: true, supportsHomepageEditor: true, supportsBackgroundPool: true,
      };
    }
    if (request.method === "PUT") {
      const { settings, sha } = await readJson(request, 128 * 1024);
      const clean = validateAppearance(settings, env.SITE_ORIGIN);
      return writeFile(env, appearancePath, JSON.stringify(clean, null, 2) + "\n", sha, "Update site background and playlist");
    }
  }
  if (pathname === "/homepage") {
    if (request.method === "GET") {
      const { content, sha } = await readFile(env, homepagePath);
      return { settings: JSON.parse(content), sha, supportsModules: true, supportsGuests: true };
    }
    if (request.method === "PUT") {
      const { settings, sha } = await readJson(request, 128 * 1024);
      if (settings?.modules?.some(block => block.items?.some(item => !item.visibility))) {
        throw new RequestError(409, "请刷新页面后再编辑可见范围。");
      }
      const clean = validateHomepage(settings, env.SITE_ORIGIN);
      return writeFile(env, homepagePath, JSON.stringify(clean, null, 2) + "\n", sha, "Update homepage content");
    }
  }
  throw new RequestError(404, "请求路径不存在。");
}

async function mac(secret, text, signature) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  if (signature === undefined) {
    return base64(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text))));
  }
  return crypto.subtle.verify("HMAC", key, Uint8Array.from(atob(signature), c => c.charCodeAt(0)), encoder.encode(text));
}

async function guestApi(request, env, path, ip) {
  const store = env.GUEST_ACCESS;
  const config = await store.get("challenge", "json");
  if (path === "/guest/settings") {
    if (request.method === "GET") return { question: config?.question || "", enabled: !!config?.enabled };
    const input = await readJson(request, 4096);
    const question = homepageText(input.question, 200, "题目", input.enabled === true);
    const answer = homepageText(input.answer, 120, "答案");
    if (input.enabled && !answer && !config?.answer) throw new RequestError(400, "首次启用时请设置答案。");
    await store.put("challenge", JSON.stringify({
      question, enabled: input.enabled === true, secret: crypto.randomUUID(),
      answer: answer ? await mac(env.ADMIN_PASSWORD, "answer:" + answer) : config?.answer,
    }));
    return { ok: true };
  }
  if (path === "/guest/question" && request.method === "GET") {
    return { question: config?.enabled ? config.question : "" };
  }
  if (!config?.enabled) throw new RequestError(403, "访客访问尚未开启。");
  if (path === "/guest/unlock" && request.method === "PUT") {
    if (!(await env.ANSWER_LIMITER.limit({key: ip})).success) throw new RequestError(429, "尝试次数过多，请稍后再试。");
    const { answer } = await readJson(request, 2048);
    const value = homepageText(answer, 120, "答案", true);
    if (!await mac(env.ADMIN_PASSWORD, "answer:" + value, config.answer)) throw new RequestError(403, "答案不正确，请重试。");
    const expires = Date.now() + 1800000;
    return { expires, token: expires + "." + await mac(config.secret, String(expires)) };
  }
  const match = request.headers.get("Authorization")?.match(/^Guest (\d{13})\.([A-Za-z0-9+/]{43}=)$/);
  if (request.method !== "GET" || !match || Number(match[1]) <= Date.now() ||
      !await mac(config.secret, match[1], match[2])) throw new RequestError(401, "访客权限已过期，请重新答题。");
  const { modules, layout } = JSON.parse((await readFile(env, homepagePath)).content);
  const admins = new Set(modules.flatMap(b => b.items.filter(i => visibilityOf(i) === "admin").map(i => i.note)).filter(Boolean));
  if (path === "/guest/homepage") {
    return { layout, modules: modules.map(b => ({
      type: b.type, layout: b.layout, title: b.title, autoNotes: b.autoNotes, wide: b.wide === true,
      items: b.items.filter(i => visibilityOf(i) !== "admin" && !admins.has(i.note)),
    })).filter(b => b.items.length || b.autoNotes || b.type === "stats") };
  }
  const slug = path.match(/^\/guest\/notes\/([a-z0-9-]+)$/)?.[1];
  const denied = new RequestError(403, "此内容不在访客范围内。");
  if (!slug || !noteName.test(slug) || admins.has(slug)) throw denied;
  const linked = modules.flatMap(block => block.items).filter(item => item.note === slug);
  if (!linked.length && !modules.some(block => block.autoNotes)) throw denied;
  const { content } = await readFile(env, "_notes/" + slug + ".md");
  const level = noteHomeVisibility(content);
  if (level === "guest" || (level === "public" && linked.some(item => visibilityOf(item) === "guest"))) {
    return { content };
  }
  throw denied;
}

export default {
  async fetch(request, env) {
    const headers = { "Cache-Control": "no-store", Vary: "Origin" };
    const respond = (body, status = 200) => Response.json(body, { status, headers });
    if (request.headers.get("Origin") !== env.SITE_ORIGIN) {
      return respond({ error: "该来源无权访问编辑接口。" }, 403);
    }
    headers["Access-Control-Allow-Origin"] = env.SITE_ORIGIN;
    if (request.method === "OPTIONS") {
      headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, OPTIONS";
      headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
      return new Response(null, { status: 204, headers });
    }

    const configurationErrors = [];
    if (!env.ADMIN_PASSWORD) configurationErrors.push("ADMIN_PASSWORD missing");
    else if (env.ADMIN_PASSWORD.length < 16) configurationErrors.push("ADMIN_PASSWORD shorter than 16 characters");
    if (!env.GITHUB_TOKEN?.trim()) configurationErrors.push("GITHUB_TOKEN missing");
    if (!env.LOGIN_LIMITER) configurationErrors.push("LOGIN_LIMITER missing");

    if (configurationErrors.length) {
      console.warn("[editor-config] " + configurationErrors.join(", "));
      return respond({ error: "编辑服务尚未配置完成。" }, 503);
    }
    try {
      const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const url = new URL(request.url);
      const path = url.pathname;
      const traffic = () => env.TRAFFIC.get(env.TRAFFIC.idFromName("site"));
      if ((path === "/visit" && request.method === "POST") || (path === "/stats" && request.method === "GET")) {
        if (!(await env.TRAFFIC_LIMITER.limit({key})).success) return respond({error:"请稍后刷新。"},429);
        if (path === "/stats") return respond(await (await traffic().fetch("https://internal/stats")).json());
        const { visitor } = await readJson(request, 256);
        if (typeof visitor !== "string" || (visitor && !/^[a-f0-9-]{36}$/i.test(visitor))) return respond({error:"无效的访客标识。"},400);
        const response = await traffic().fetch("https://internal/visit", {
          method:"POST", body:JSON.stringify({ip:key,visitor}),
        });
        return respond(await response.json());
      }
      const { success } = await env.LOGIN_LIMITER.limit({ key });
      if (!success) return respond({ error: "请求次数过多，请稍后重试。" }, 429);
      if (path.startsWith("/guest/") && path !== "/guest/settings") {
        return respond(await guestApi(request, env, path, key));
      }
      if (path === "/admin/password" && request.method === "PUT") {
        const { password } = await readJson(request, 4096);
        if (typeof password !== "string" || password.trim().length < 16 || password.length > 240 ||
            /[\r\n]/.test(password)) throw new RequestError(400, "新密码须为 16 至 240 个字符。");
        if ("Bearer " + base64(encoder.encode(password)) === request.headers.get("Authorization")) {
          throw new RequestError(400, "新密码不能与当前密码相同。");
        }
        if (!await authenticate(request, env, password)) throw new RequestError(403, "当前密码不正确。");
        return respond({ ok: true });
      }
      if (!await authenticate(request, env)) {
        return respond({ error: "密码不正确。" }, 401);
      }
      if (path === "/stats/details" && request.method === "GET") {
        return respond(await (await traffic().fetch("https://internal/details" + url.search)).json());
      }
      if (path === "/guest/settings") return respond(await guestApi(request, env, path, key));
      return respond(await handle(request, env));
    } catch (error) {
      if (error instanceof RequestError) return respond({ error: error.message }, error.status);
      return respond({ error: "编辑服务暂时不可用。" }, 502);
    }
  },
};
