import { appearanceReady, applyAppearance, mediaUrl } from "./appearance.js";

const byId = (id) => document.getElementById(id);
const panel = byId("editor");
const status = byId("editor-status");
const login = byId("editor-login");
const workspace = byId("editor-workspace");
const passwordInput = byId("editor-password");
const passwordToggle = byId("toggle-password");
const noteSelect = byId("note-select");
const noteSlug = byId("note-slug");
const noteSource = byId("note-source");
const noteEditor = byId("note-editor");
const notePreview = byId("note-preview");
const previewButton = byId("preview-note");
const publishedNote = byId("published-note");
const appearanceEditor = byId("appearance-editor");
const trackFields = byId("track-fields");
const targetNote = new URLSearchParams(location.search).get("edit");
const template = '---\ntitle: "笔记标题"\n---\n# 笔记标题\n\n';

let credential = "";
let unlocked = false;
let busy = false;
let openNote = "";
let noteSha = null;
let savedNote = template;
let appearanceSha = null;
let savedAppearance;
let markdownParser;
let previewTimer;

function setupUrl(config) {
  try {
    const url = new URL(config);
    if (url.protocol === "https:" && !url.username && !url.password &&
        url.pathname === "/" && !url.search && !url.hash) return url.origin;
  } catch {
    return "";
  }
  return "";
}

const apiUrl = setupUrl(panel.dataset.apiUrl);

class EditorError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function api(path, data) {
  const response = await fetch(apiUrl + path, {
    method: data === undefined ? "GET" : "PUT",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${credential}`,
      ...(data === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = response.status === 503
      ? "编辑服务尚未配置完成。请检查 Cloudflare 中的 ADMIN_PASSWORD 和 GITHUB_TOKEN。"
      : result.error || "编辑服务请求失败。";
    throw new EditorError(response.status, message);
  }
  return result;
}

function showLogin() {
  credential = "";
  workspace.hidden = true;
  login.hidden = false;
}

async function run(action, { focus } = {}) {
  if (busy) return;
  busy = true;
  const fields = [...login.querySelectorAll("input, button"), ...workspace.querySelectorAll("fieldset"), byId("editor-logout")];
  fields.forEach((field) => { field.disabled = true; });
  status.textContent = "处理中…";
  try {
    await action();
  } catch (error) {
    status.textContent = error.name === "TimeoutError" || error instanceof TypeError
      ? "编辑服务连接失败或超时。请稍后重试。"
      : error.message;
    if (error.status === 401) {
      showLogin();
      if (unlocked) status.textContent = "请重新输入密码。未保存的内容仍在此页面。";
      focus = passwordInput;
    }
  } finally {
    fields.forEach((field) => { field.disabled = false; });
    busy = false;
    if (focus && !focus.closest("[hidden]")) focus.focus();
  }
}

function hideNotePreview() {
  clearTimeout(previewTimer);
  notePreview.hidden = true;
  notePreview.removeAttribute("srcdoc");
  previewButton.setAttribute("aria-expanded", "false");
  previewButton.textContent = "预览 Markdown";
}

async function loadNote(slug) {
  const file = slug ? await api(`/notes/${encodeURIComponent(slug)}`) : { content: template, sha: null };
  openNote = slug;
  noteSha = file.sha;
  savedNote = file.content;
  noteSelect.value = slug;
  noteSlug.value = slug;
  noteSlug.readOnly = Boolean(slug);
  noteSource.value = file.content;
  publishedNote.hidden = true;
  hideNotePreview();
}

function noteDirty() {
  return noteSource.value !== savedNote || (!openNote && Boolean(noteSlug.value));
}

function getMarkdownParser() {
  if (markdownParser) return markdownParser;
  markdownParser = import("./vendor/markdown-it.min.js")
    .then(({ default: MarkdownIt }) => new MarkdownIt({ html: false }))
    .catch(() => {
      markdownParser = undefined;
      throw new Error("Markdown 预览加载失败。");
    });
  return markdownParser;
}

async function renderNotePreview() {
  const markdown = await getMarkdownParser();
  const body = noteSource.value.replace(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "");
  notePreview.srcdoc = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'">
<style>body{color:#1f2937;font:16px/1.65 system-ui,sans-serif;padding:.25rem .8rem;overflow-wrap:anywhere}img{max-width:100%}pre{overflow:auto;background:#f3f6fa;padding:.75rem}table{border-collapse:collapse}td,th{padding:.25rem .5rem;border:1px solid #cbd5e1}a{color:#1756a9}</style>
<main>${markdown.render(body)}</main></html>`;
}

function addTrack(track = { title: "", url: "" }) {
  if (trackFields.children.length >= 20) {
    status.textContent = "播放列表最多可添加 20 首曲目。";
    return;
  }
  const row = byId("track-template").content.firstElementChild.cloneNode(true);
  row.querySelector("[data-track-title]").value = track.title;
  row.querySelector("[data-track-url]").value = track.url;
  row.querySelector("[data-remove-track]").addEventListener("click", () => row.remove());
  row.querySelector('[data-move-track="up"]').addEventListener("click", (event) => {
    const previous = row.previousElementSibling;
    if (previous) previous.before(row);
    event.currentTarget.focus();
  });
  row.querySelector('[data-move-track="down"]').addEventListener("click", (event) => {
    const next = row.nextElementSibling;
    if (next) next.after(row);
    event.currentTarget.focus();
  });
  trackFields.append(row);
}

function readAppearanceInputs() {
  return {
    backgroundColor: byId("background-color").value,
    backgroundImage: byId("background-image").value.trim(),
    tracks: Array.from(trackFields.children, (row) => ({
      title: row.querySelector("[data-track-title]").value.trim(),
      url: row.querySelector("[data-track-url]").value.trim(),
    })),
  };
}

function showBackgroundPreview(address) {
  const preview = byId("background-preview");
  const path = mediaUrl(address);
  preview.hidden = !path;
  if (path) preview.src = path;
  else preview.removeAttribute("src");
}

function showAppearanceInputs(settings) {
  byId("background-color").value = settings.backgroundColor;
  byId("background-image").value = settings.backgroundImage;
  showBackgroundPreview(settings.backgroundImage);
  trackFields.replaceChildren();
  settings.tracks.forEach(addTrack);
}

function appearanceDirty() {
  return Boolean(savedAppearance && JSON.stringify(readAppearanceInputs()) !== JSON.stringify(savedAppearance));
}

function validatedAppearance() {
  if (!appearanceEditor.reportValidity()) return null;
  const settings = readAppearanceInputs();
  if (settings.backgroundImage && !mediaUrl(settings.backgroundImage)) {
    status.textContent = "背景图请填写 HTTPS 直链或以 / 开头的站内路径。";
    byId("background-image").focus();
    return null;
  }
  if (settings.tracks.some((track) => !track.title || !mediaUrl(track.url))) {
    status.textContent = "请为每首曲目填写曲名和可直接播放的 HTTPS 或站内音频地址。";
    return null;
  }
  return settings;
}

byId("manage-notes").addEventListener("click", () => {
  panel.open = true;
  if (!login.hidden) passwordInput.focus();
});
if (location.hash === "#editor" || targetNote) panel.open = true;

if (!apiUrl) {
  status.textContent = "编辑服务尚未启用。";
} else {
  login.hidden = false;

  passwordToggle.addEventListener("click", () => {
    const show = passwordInput.type === "password";
    passwordInput.type = show ? "text" : "password";
    passwordToggle.textContent = show ? "隐藏密码" : "显示密码";
    passwordToggle.setAttribute("aria-pressed", String(show));
  });

  login.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy) return;
    const bytes = new TextEncoder().encode(passwordInput.value);
    credential = btoa(String.fromCharCode(...bytes));
    passwordInput.value = "";
    if (passwordInput.type === "text") passwordToggle.click();

    run(async () => {
      try {
        const { notes } = await api("/notes");
        if (!unlocked) {
          const appearance = await api("/appearance");
          noteSelect.replaceChildren(new Option("新建笔记", ""),
            ...notes.map((note) => new Option(note + ".md", note)));
          await loadNote(notes.includes(targetNote) ? targetNote : "");
          savedAppearance = appearance.settings;
          appearanceSha = appearance.sha;
          showAppearanceInputs(savedAppearance);
        }
        unlocked = true;
        workspace.hidden = false;
        login.hidden = true;
        status.textContent = "已登录。可以在本页编辑笔记、背景和播放列表。";
      } catch (error) {
        credential = "";
        throw error;
      }
    }, { focus: noteSelect });
  });

  byId("editor-logout").addEventListener("click", () => {
    if ((noteDirty() || appearanceDirty()) && !confirm("退出编辑会丢弃本页未保存的修改。继续吗？")) return;
    showLogin();
    unlocked = false;
    loadNote("");
    trackFields.replaceChildren();
    showBackgroundPreview("");
    if (savedAppearance) applyAppearance(savedAppearance);
    savedAppearance = undefined;
    appearanceSha = null;
    status.textContent = "已退出编辑。";
    passwordInput.focus();
  });

  window.addEventListener("beforeunload", (event) => {
    if (!unlocked || (!noteDirty() && !appearanceDirty())) return;
    event.preventDefault();
    event.returnValue = "";
  });

  noteSelect.addEventListener("change", () => {
    const slug = noteSelect.value;
    noteSelect.value = openNote;
    if (noteDirty() && !confirm("切换文章会丢弃当前未保存的笔记草稿。继续吗？")) return;
    run(async () => {
      await loadNote(slug);
      status.textContent = slug ? `已载入 ${slug}.md。` : "请输入新笔记的文件名和正文。";
    });
  });

  previewButton.addEventListener("click", () => {
    if (!notePreview.hidden) {
      hideNotePreview();
      return;
    }
    run(async () => {
      await renderNotePreview();
      notePreview.hidden = false;
      previewButton.setAttribute("aria-expanded", "true");
      previewButton.textContent = "关闭预览";
      status.textContent = "已生成 Markdown 预览。";
    });
  });

  noteSource.addEventListener("input", () => {
    if (notePreview.hidden) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderNotePreview, 180);
  });

  noteSource.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (!busy) noteEditor.requestSubmit();
    }
  });

  noteEditor.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!noteDirty()) {
      status.textContent = "当前笔记没有待保存的修改。";
      return;
    }
    const slug = noteSlug.value;
    const content = noteSource.value;
    run(async () => {
      const result = await api(`/notes/${encodeURIComponent(slug)}`, { content, sha: noteSha });
      noteSha = result.sha;
      savedNote = content;
      if (!openNote) noteSelect.add(new Option(slug + ".md", slug));
      openNote = slug;
      noteSelect.value = slug;
      noteSlug.readOnly = true;
      publishedNote.href = new URL(`notes/${encodeURIComponent(slug)}/`, location.origin + location.pathname);
      publishedNote.hidden = false;
      status.textContent = "笔记已保存。GitHub Pages 部署完成后，公开文章和首页列表会更新。";
    });
  });

  byId("add-track").addEventListener("click", () => addTrack());
  byId("clear-background").addEventListener("click", () => {
    byId("background-image").value = "";
    showBackgroundPreview("");
  });
  byId("restore-appearance").addEventListener("click", () => {
    showAppearanceInputs(savedAppearance);
    applyAppearance(savedAppearance);
    status.textContent = "已恢复上次保存的背景和播放列表。";
  });
  byId("preview-appearance").addEventListener("click", () => {
    const settings = validatedAppearance();
    if (!settings) return;
    run(async () => {
      await appearanceReady;
      applyAppearance(settings);
      showBackgroundPreview(settings.backgroundImage);
      status.textContent = "已预览背景和播放列表。预览尚未发布。";
    });
  });
  appearanceEditor.addEventListener("submit", (event) => {
    event.preventDefault();
    const settings = validatedAppearance();
    if (!settings) return;
    if (!appearanceDirty()) {
      status.textContent = "当前背景和播放列表没有待保存的修改。";
      return;
    }
    run(async () => {
      const result = await api("/appearance", { settings, sha: appearanceSha });
      appearanceSha = result.sha;
      savedAppearance = settings;
      await appearanceReady;
      applyAppearance(settings);
      showBackgroundPreview(settings.backgroundImage);
      status.textContent = "背景和音乐已保存，站点部署后对访客生效。";
    });
  });
}
