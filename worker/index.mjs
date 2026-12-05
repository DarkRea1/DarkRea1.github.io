const encoder = new TextEncoder();
const decoder = new TextDecoder();
const noteName = /^[a-z0-9][a-z0-9-]{0,79}$/;
const version = /^[a-f0-9]{40}$/;
const appearancePath = "assets/site-appearance.json";
const maxNoteSize = 256 * 1024;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function base64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function hasPassword(request, password) {
  const credential = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9+/=]{1,1024})$/);
  if (!credential) return false;

  let provided;
  try {
    provided = Uint8Array.from(atob(credential[1]), (character) => character.charCodeAt(0));
  } catch {
    return false;
  }
  if (!provided.length) return false;

  const options = { name: "HMAC", hash: "SHA-256" };
  const [knownKey, providedKey] = await Promise.all([
    crypto.subtle.importKey("raw", encoder.encode(password), options, false, ["verify"]),
    crypto.subtle.importKey("raw", provided, options, false, ["sign"]),
  ]);
  const challenge = encoder.encode("homepage-editor");
  const signature = await crypto.subtle.sign("HMAC", providedKey, challenge);
  return crypto.subtle.verify("HMAC", knownKey, signature, challenge);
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
      content: base64(encoder.encode(content)),
      message,
      ...(sha === null ? {} : { sha }),
    },
  });
  return { sha: result.content.sha, commit: result.commit.html_url };
}

async function readJson(request, limit) {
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
  try {
    const data = JSON.parse(decoder.decode(bytes));
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new RequestError(400, "请求格式不正确。");
  }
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
  return {
    backgroundColor: settings.backgroundColor,
    backgroundImage: validateMediaUrl(settings.backgroundImage, origin, true),
    backgroundFit: settings.backgroundFit === "contain" ? "contain" : "cover",
    tracks: settings.tracks.map((track) => {
      if (typeof track?.title !== "string" || !track.title.trim() || track.title.length > 120) {
        throw new RequestError(400, "请输入曲名，长度最多 120 字符。");
      }
      return { title: track.title.trim(), url: validateMediaUrl(track.url, origin) };
    }),
  };
}

async function handle(request, env) {
  const { pathname } = new URL(request.url);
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
      return writeFile(env, path, content, sha, `${sha === null ? "Add" : "Edit"} note: ${match[1]}`);
    }
  }

  if (pathname === "/appearance") {
    if (request.method === "GET") {
      const { content, sha } = await readFile(env, appearancePath);
      return { settings: JSON.parse(content), sha, supportsBackgroundFit: true };
    }
    if (request.method === "PUT") {
      const { settings, sha } = await readJson(request, 128 * 1024);
      const clean = validateAppearance(settings, env.SITE_ORIGIN);
      return writeFile(env, appearancePath, JSON.stringify(clean, null, 2) + "\n", sha, "Update site background and playlist");
    }
  }
  throw new RequestError(404, "请求路径不存在。");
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
      headers["Access-Control-Allow-Methods"] = "GET, PUT, OPTIONS";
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
      const { success } = await env.LOGIN_LIMITER.limit({ key });
      if (!success) return respond({ error: "请求次数过多，请稍后重试。" }, 429);
      if (!await hasPassword(request, env.ADMIN_PASSWORD)) {
        return respond({ error: "密码不正确。" }, 401);
      }
      return respond(await handle(request, env));
    } catch (error) {
      if (error instanceof RequestError) return respond({ error: error.message }, error.status);
      return respond({ error: "编辑服务暂时不可用。" }, 502);
    }
  },
};
