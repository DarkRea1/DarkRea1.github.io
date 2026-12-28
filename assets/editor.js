import "./traffic.js";
import { importWallpaper, setWallpaper } from "./wallpaper.js";
import { applyBBCode } from "./bbcode.js";
import { appearanceReady, applyAppearance, applyGlassTransparency, bringMusicToFront, glassTransparency, mediaUrl } from "./appearance.js";
import { frontMatter, markdownContinuation, noteHomeVisibility, setNoteHomeVisibility } from "./markdown-editing.js";

const byId = (id) => document.getElementById(id);
const panel = byId("editor");
const loginTrigger = byId("open-login");
const editorTrigger = byId("open-editor");
const styleTrigger = byId("open-style");
const status = byId("editor-status");
const login = byId("editor-login");
const logout = byId("editor-logout");
const workspace = byId("editor-workspace");
const passwordInput = byId("editor-password");
const passwordToggle = byId("toggle-password");
const noteSelect = byId("note-select");
const noteSlug = byId("note-slug");
const noteSource = byId("note-source");
const noteVisibility = byId("note-visibility");
const noteEditor = byId("note-editor");
const notePreview = byId("note-preview");
const noteScrollSync = byId("note-scroll-sync");
const notePreviewPane = byId("note-preview-pane");
const notePreviewError = byId("note-preview-error");
const previewButton = byId("preview-note");
const smartNotes = byId("note-smart");
const publishedNote = byId("published-note");
const contentViews = byId("content-views");
const notesView = byId("edit-notes-view");
const homeView = byId("edit-home-view");
const homeEditor = byId("homepage-editor");
const homeFields = byId("homepage-fields");
const homeMessage = byId("homepage-editor-message");
const homeTitle = byId("home-title");
const homeIntro = byId("home-intro");
const homeGithub = byId("home-github");
const homePreview = byId("home-preview");
const moduleFields = byId("module-fields");
const appearanceEditor = byId("appearance-editor");
const trackFields = byId("track-fields");
const audition = byId("track-audition");
const auditionStatus = byId("audition-status");
const backgroundColor = byId("background-color");
const backgroundImage = byId("background-image");
const backgroundList = byId("background-list");
const backgroundFit = byId("background-fit");
const glassSlider = byId("glass-transparency");
const glassValue = byId("glass-value");
const wallpaper = byId("wallpaper-select");
const motion = byId("wallpaper-motion");
const dust = byId("wallpaper-dust");
const follow = byId("wallpaper-follow");
const repoImage = byId("repo-image");
const repoAudio = byId("repo-audio");
const mediaAvailability = byId("media-availability");
const colorPresets = [...byId("background-colors").querySelectorAll("[data-color]")];
const noteName = /^[a-z0-9][a-z0-9-]{0,79}$/;
const standaloneNote = editorTrigger.dataset.noteSlug || "";
const linkedNote = new URLSearchParams(location.search).get("edit") || "";
const template = '---\ntitle: "笔记标题"\n---\n# 笔记标题\n\n';

let requestedNote = noteName.test(linkedNote) ? standaloneNote || linkedNote : "";
let noteOpener;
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
let previewScrollProgress = 0;
const syncedScrollPositions = new WeakMap();
let mode = "notes";
let supportsMediaLibrary = false;
let supportsHomepageEditor = false;
let homepageSha = null;
let savedHomepage;
let mediaLoaded = false;
const localMedia = new Map();
const maxBackgrounds = 30;
let backgroundImages = [];
let supportsBackgroundPool = false;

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

async function api(path, data, auth = "Bearer " + credential) {
  const binary = data instanceof Blob;
  const response = await fetch(apiUrl + path, {
    method: data === undefined ? "GET" : "PUT",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(binary ? 90000 : 15000),
    headers: {
      Authorization: auth,
      ...(data === undefined ? {} : { "Content-Type": binary ? "application/octet-stream" : "application/json" }),
    },
    body: binary || data === undefined ? data : JSON.stringify(data),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    let message = response.status === 503
      ? "编辑服务尚未配置完成。请检查 Cloudflare 中的 ADMIN_PASSWORD 和 GITHUB_TOKEN。"
      : result.error || "编辑服务请求失败。";
    if (message === "GitHub 请求失败。请检查令牌权限和仓库设置。") {
      message = "主页密码已通过验证，但连接 GitHub 仓库失败。请更新编辑服务后重试，界面会显示具体原因。";
    }
    throw new EditorError(response.status, message);
  }
  return result;
}

function showLogin() {
  credential = "";
  resetPasswordForm();
  byId("home-actions").hidden = true;
  workspace.hidden = true;
  logout.hidden = true;
  login.hidden = false;
  updateEditorAccess(false);
}

const hiddenNoteBody = byId("hidden-note-body");

async function renderHiddenNote(article, content) {
  const parser = await getMarkdownParser();
  article.replaceChildren(renderRichText(parser, content.replace(frontMatter, "")).content);
}

export async function readHiddenNote(slug) {
  try {
    const file = guestSession ? await guestRead("/notes/" + slug) : await api(`/notes/${encodeURIComponent(slug)}`);
    const article = document.createElement("article");
    await renderHiddenNote(article, file.content);
    return article;
  } catch (error) {
    if (error.status === 401 && !guestSession) showLogin();
    throw error;
  }
}

function updateEditorAccess(authenticated) {
  if (!authenticated) {
    hiddenNoteBody?.replaceChildren();
    document.dispatchEvent(new Event("editor-locked"));
  }
  if (savedHomepage) renderModules(savedHomepage.modules, authenticated);
  loginTrigger.hidden = authenticated;
  document.querySelectorAll("[data-editor-unlocked]").forEach((element) => {
    element.hidden = !authenticated;
  });
}

async function run(action, { focus } = {}) {
  if (busy) return;
  busy = true;
  const fields = [...login.querySelectorAll("input, button"), ...panel.querySelectorAll("#home-actions button"), ...workspace.querySelectorAll("fieldset, .appearance-actions button, #content-views button"), byId("editor-logout")];
  fields.forEach((field) => { field.disabled = true; });
  status.removeAttribute("data-error");
  status.textContent = "处理中…";
  try {
    await action();
  } catch (error) {
    status.setAttribute("data-error", "");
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
    if (panel.open && focus && !focus.closest("[hidden]")) focus.focus();
  }
}

function scheduleNotePreview(delay = 0) {
  clearTimeout(previewTimer);
  if (!panel.open || mode !== "notes" || workspace.hidden || notePreviewPane.hidden) return;
  previewTimer = setTimeout(() => {
    renderNotePreview().catch(() => {
      notePreviewError.hidden = false;
      notePreviewError.textContent = "Markdown 预览加载失败，可以关闭后重新打开预览。";
    });
  }, delay);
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
  noteSource.scrollTop = 0;
  previewScrollProgress = 0;
  syncNoteHomeVisibility();
  publishedNote.hidden = true;
  scheduleNotePreview();
}

async function loadRequestedNote() {
  if (requestedNote && requestedNote !== openNote) await loadNote(requestedNote);
  requestedNote = "";
}

function noteDirty() {
  return noteSource.value !== savedNote || (!openNote && Boolean(noteSlug.value));
}

function syncNoteHomeVisibility() {
  noteVisibility.disabled = !frontMatter.test(noteSource.value);
  noteVisibility.value = noteHomeVisibility(noteSource.value) || "";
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

function renderRichText(markdown, source) {
  const preview = document.createElement("template");
  preview.innerHTML = markdown.render(source);
  applyBBCode(preview.content);
  return preview;
}

async function renderHomeMarkdown(root) {
  const elements = Array.from(root.querySelectorAll("[data-home-markdown]"), (element) => ({
    element, source: element.textContent,
  })).filter(({ source }) => source.trim());
  if (!elements.length) return;
  const markdown = await getMarkdownParser();
  for (const { element, source } of elements) {
    if (element.isConnected && element.textContent === source) {
      element.replaceChildren(renderRichText(markdown, source).content);
    }
  }
}

async function renderNotePreview() {
  const markdown = await getMarkdownParser();
  if (!panel.open || mode !== "notes" || workspace.hidden || notePreviewPane.hidden) return;
  const body = noteSource.value.replace(frontMatter, "");
  notePreviewError.hidden = true;
  const preview = renderRichText(markdown, body);
  notePreview.srcdoc = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'">
<style>html{scrollbar-width:none}html::-webkit-scrollbar{display:none}body{color:#1f2937;font:16px/1.65 system-ui,sans-serif;margin:.8rem;overflow-wrap:anywhere}main>:first-child{margin-top:0}img{max-width:100%}pre{overflow:auto;background:#f3f6fa;padding:.75rem}table{border-collapse:collapse}td,th{padding:.25rem .5rem;border:1px solid #cbd5e1}a{color:#1756a9}</style>
<main>${preview.innerHTML}</main></html>`;
}

function scrollRange(element) {
  return Math.max(0, element.scrollHeight - element.clientHeight);
}

function scrollProgress(element) {
  const range = scrollRange(element);
  return range ? Math.min(1, Math.max(0, element.scrollTop / range)) : 0;
}

function setScrollProgress(element, progress) {
  const before = element.scrollTop;
  element.scrollTop = progress * scrollRange(element);
  if (element.scrollTop !== before) syncedScrollPositions.set(element, element.scrollTop);
}

function wasSyncedScroll(element) {
  const expected = syncedScrollPositions.get(element);
  syncedScrollPositions.delete(element);
  return expected === element.scrollTop;
}

function noteScrollIsLinked() {
  return noteScrollSync.getAttribute("aria-pressed") === "true" && !notePreviewPane.hidden;
}

function alignPreview() {
  const preview = notePreview.contentDocument?.scrollingElement;
  if (!preview) return;
  previewScrollProgress = scrollProgress(noteSource);
  setScrollProgress(preview, previewScrollProgress);
}

notePreview.addEventListener("load", () => {
  const doc = notePreview.contentDocument;
  const preview = doc?.scrollingElement;
  if (!preview || !doc.querySelector("main")) return;
  doc.addEventListener("scroll", () => {
    if (wasSyncedScroll(preview)) return;
    previewScrollProgress = scrollProgress(preview);
    if (noteScrollIsLinked() && scrollRange(preview)) setScrollProgress(noteSource, previewScrollProgress);
  }, { passive: true });
  if (noteScrollIsLinked()) alignPreview();
  else setScrollProgress(preview, previewScrollProgress);
});

noteSource.addEventListener("scroll", () => {
  if (!wasSyncedScroll(noteSource) && noteScrollIsLinked() && scrollRange(noteSource)) alignPreview();
}, { passive: true });

noteScrollSync.addEventListener("click", () => {
  const enabled = !noteScrollIsLinked();
  noteScrollSync.setAttribute("aria-pressed", String(enabled));
  if (enabled) alignPreview();
});

function bindSummary(row, field, fallback) {
  const update = () => {
    row.querySelector("summary").textContent = field.value.trim() || fallback();
  };
  field.addEventListener("input", update);
  update();
  return update;
}

function addTrack(track = { title: "", url: "" }) {
  if (trackFields.children.length >= 20) {
    status.textContent = "播放列表最多可添加 20 首曲目。";
    return false;
  }
  const row = byId("track-template").content.firstElementChild.cloneNode(true);
  row.querySelector("[data-track-title]").value = track.title;
  bindSummary(row, row.querySelector("[data-track-title]"), () => "新曲目");
  row.querySelector("[data-track-url]").value = track.url;
  row.querySelector("[data-test-track]").addEventListener("click", () => {
    const url = previewUrl(row.querySelector("[data-track-url]").value.trim());
    auditionStatus.hidden = false;
    if (!url) {
      auditionStatus.textContent = "请先填写可直接播放的 HTTPS 或站内音频地址。";
      return;
    }
    byId("music-audio").pause();
    audition.src = url;
    audition.hidden = false;
    auditionStatus.textContent = "试听 · " + (row.querySelector("[data-track-title]").value.trim() || "未命名曲目");
    audition.play().catch((error) => {
      if (error.name !== "AbortError" && audition.src === url) {
        auditionStatus.textContent = "试听未能播放，请检查音频直链或点击播放器的播放键。";
      }
    });
  });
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
  return true;
}

function previewUrl(url) {
  return localMedia.get(url) || mediaUrl(url);
}

function clearLocalMedia() {
  for (const url of localMedia.values()) URL.revokeObjectURL(url);
  localMedia.clear();
}

function addMediaOption(select, item) {
  const label = item.name.replace(/-[a-f0-9]{24}(?=\.)/, "");
  const existing = [...select.options].find((option) => option.value === item.url);
  if (existing) return existing;
  const option = new Option(label, item.url);
  option.title = item.url;
  select.add(option);
  return option;
}

async function refreshMedia() {
  const media = await api("/media");
  repoImage.replaceChildren(new Option("选择图片", ""));
  repoAudio.replaceChildren(new Option("选择音频", ""));
  for (const item of media.wallpaper || []) {
    if (/^\/assets\/wallpapers\/[a-z0-9-]+\.rig$/.test(item.url)) addMediaOption(wallpaper, item);
  }
  media.image.forEach((item) => addMediaOption(repoImage, item));
  media.audio.forEach((item) => addMediaOption(repoAudio, item));
  repoImage.value = backgroundImage.value;
  if (repoImage.selectedIndex < 0) repoImage.selectedIndex = 0;
  mediaLoaded = true;
  mediaAvailability.textContent = media.truncated
    ? "仓库素材较多，当前仅显示部分结果。"
    : `仓库素材：${media.image.length} 张图片，${media.audio.length} 首音频。`;
}

function addSelectedAudio(url, name) {
  if (readAppearanceInputs().tracks.some((track) => track.url === url)) {
    status.textContent = "这首音频已在播放列表里。";
    return false;
  }
  return addTrack({ url, title: name.replace(/\.[^.]+$/, "").slice(0, 120) });
}

function showBackgroundList() {
  backgroundList.replaceChildren(...backgroundImages.map((url) => {
    const item = document.createElement("li");
    const name = [...repoImage.options].find((option) => option.value === url)?.text || url;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "移除";
    remove.setAttribute("aria-label", `从随机列表移除 ${name}`);
    remove.addEventListener("click", () => {
      backgroundImages = backgroundImages.filter((image) => image !== url);
      item.remove();
      byId("add-background").focus();
    });
    item.append(name, remove);
    return item;
  }));
}

function addBackground(url) {
  if (!mediaUrl(url)) return "请先填写有效的背景图片地址。";
  if (backgroundImages.includes(url)) return "这张图片已在随机列表里。";
  if (backgroundImages.length >= maxBackgrounds) return `随机背景最多可添加 ${maxBackgrounds} 张图片。`;
  backgroundImages.push(url);
  showBackgroundList();
  return "";
}

function uploadFiles(input, kind, maximumMiB) {
  const files = Array.from(input.files);
  input.value = "";
  if (!files.length) return;
  const imageBatch = kind === "image";
  run(async () => {
    let uploaded = 0;
    let message = "";
    for (const [index, file] of files.entries()) {
      if (!file.size || file.size > maximumMiB * 1024 * 1024) {
        message ||= `${file.name} 为空或超过 ${maximumMiB} MiB。`;
        continue;
      }
      if (imageBatch && supportsBackgroundPool && backgroundImages.length >= maxBackgrounds) {
        message ||= `随机背景已达到 ${maxBackgrounds} 张，请先移除部分图片。`;
        break;
      }
      if (!imageBatch && trackFields.children.length >= 20) {
        message ||= "播放列表已达到 20 首，请先移除部分曲目。";
        break;
      }
      status.textContent = `正在上传 ${index + 1}/${files.length}…`;
      try {
        const result = await api(`/media/${kind}?name=${encodeURIComponent(file.name)}`, file);
        const existing = localMedia.get(result.url);
        if (existing) URL.revokeObjectURL(existing);
        localMedia.set(result.url, URL.createObjectURL(file));
        if (imageBatch) {
          addMediaOption(repoImage, result);
          if (supportsBackgroundPool) addBackground(result.url);
          if (!uploaded && (!supportsBackgroundPool || files.length === 1 || !backgroundImage.value.trim())) {
            backgroundImage.value = result.url;
            showBackgroundPreview();
          }
        } else {
          addMediaOption(repoAudio, result);
          repoAudio.value = result.url;
          addSelectedAudio(result.url, result.name);
        }
        uploaded++;
      } catch (error) {
        if (error.status === 401) throw error;
        const detail = error.name === "TimeoutError" || error instanceof TypeError ? "连接失败或超时。" : error.message;
        message ||= `${file.name}：${detail}`;
        if (error.status === 429) {
          message = detail;
          break;
        }
      }
    }
    if (message) status.setAttribute("data-error", "");
    status.textContent = [`已上传 ${uploaded}/${files.length} 个文件。`, message,
      uploaded ? "点击「保存背景和音乐」发布设置。" : ""].filter(Boolean).join(" ");
  });
}

function readAppearanceInputs() {
  return {
    wallpaper: wallpaper.value,
    motion: Number(motion.value),
    dust: dust.checked,
    follow: follow.checked,
    backgroundColor: backgroundColor.value,
    backgroundImage: backgroundImage.value.trim(),
    backgroundImages: [...backgroundImages],
    backgroundFit: backgroundFit.value,
    glassTransparency: Number(glassSlider.value),
    tracks: Array.from(trackFields.children, (row) => ({
      title: row.querySelector("[data-track-title]").value.trim(),
      url: row.querySelector("[data-track-url]").value.trim(),
    })),
  };
}

function showBackgroundPreview() {
  const sample = byId("background-sample");
  const preview = byId("background-preview");
  const address = backgroundImage.value.trim();
  const path = previewUrl(address);
  repoImage.value = address;
  if (repoImage.selectedIndex < 0) repoImage.selectedIndex = 0;
  sample.style.backgroundColor = backgroundColor.value;
  sample.style.setProperty("--sample-fit", backgroundFit.value);
  colorPresets.forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.color === backgroundColor.value));
  });
  const feedback = byId("background-preview-status");
  feedback.hidden = !address || Boolean(path);
  feedback.textContent = feedback.hidden ? "" : "请输入 HTTPS 图片直链或站内路径。";
  preview.hidden = !path;
  if (!path) preview.removeAttribute("src");
  else if (preview.src !== path) preview.src = path;
  else if (preview.complete && !preview.naturalWidth) {
    preview.hidden = true;
    feedback.hidden = false;
    feedback.textContent = "背景图加载失败，请检查图片直链。";
  }
}

function updateWallpaperControls() {
  byId("wallpaper-options").hidden = !wallpaper.value;
  byId("motion-value").textContent = motion.value + "%";
}

function showAppearanceInputs(settings) {
  if (settings.wallpaper) addMediaOption(wallpaper, { url: settings.wallpaper, name: settings.wallpaper.split("/").pop() });
  wallpaper.value = settings.wallpaper || "";
  motion.value = settings.motion ?? 100;
  dust.checked = settings.dust !== false;
  follow.checked = settings.follow !== false;
  updateWallpaperControls();
  backgroundColor.value = settings.backgroundColor;
  backgroundImage.value = settings.backgroundImage;
  backgroundImages = [...settings.backgroundImages];
  showBackgroundList();
  backgroundFit.value = settings.backgroundFit;
  glassSlider.value = settings.glassTransparency;
  glassValue.value = `${glassSlider.value}%`;
  showBackgroundPreview();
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

const catalog = new Map();
for (const a of byId("note-catalog")?.content.querySelectorAll("a") || []) {
  catalog.set(a.dataset.slug, {
    title: a.textContent, description: a.dataset.description, url: a.getAttribute("href"),
    visibility: a.dataset.visibility, access: a.dataset.access,
  });
}

function createRow(parent, type) {
  const row = byId(type + "-template").content.firstElementChild.cloneNode(true);
  row.querySelector("[data-up]").onclick = () => row.previousElementSibling?.before(row);
  row.querySelector("[data-down]").onclick = () => row.nextElementSibling?.after(row);
  row.querySelector("[data-remove]").onclick = () => {
    if (type === "item" || confirm("移除此模块及其条目？文档文件会保留。")) row.remove();
  };
  parent.append(row);
  return row;
}

function attachToolbar(field) {
  const bar = byId("bb-toolbar").content.firstElementChild.cloneNode(true);
  const color = bar.querySelector("input");
  const size = bar.querySelector("select");
  (field.closest(".markdown-panes") || field).before(bar);

  function insert(tag) {
    let start = field.selectionStart, end = field.selectionEnd;
    const name = tag.split("=")[0];
    const open = "[" + tag + "]";
    const close = "[/" + name + "]";
    const selected = field.value.slice(start, end);
    const body = selected || (name === "img" ? "https://" : name === "list" ? "[*]条目一\n[*]条目二" : "");
    // Recolor or resize the selection without nesting the previous value.
    if (name === "size" || name === "color") {
      const before = field.value.slice(0, start);
      const prev = before.slice(before.lastIndexOf("["));
      if (prev.startsWith("[" + name + "=") && prev.endsWith("]") && field.value.startsWith(close, end)) {
        start -= prev.length;
        end += close.length;
      }
    }
    const replacement = open + body + close;
    if (field.maxLength >= 0 && field.value.length + replacement.length - (end - start) > field.maxLength) {
      status.textContent = "添加格式后会超出 " + field.maxLength + " 字的限制，请缩短内容。";
      return;
    }
    const scroll = field.scrollTop;
    field.focus({ preventScroll: true });
    field.setRangeText(replacement, start, end, "end");
    const cursor = start + open.length;
    if (name === "url") field.setSelectionRange(start + 5, cursor - 1);
    else field.setSelectionRange(cursor, cursor + body.length);
    field.scrollTop = scroll;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }

  bar.addEventListener("click", event => {
    const tag = event.target.closest("button")?.dataset.tag;
    if (tag) insert(tag === "color" ? "color=" + color.value : tag);
  });
  color.addEventListener("change", () => insert("color=" + color.value));
  size.addEventListener("change", () => {
    if (size.value) insert("size=" + size.value);
    size.value = "";
  });
}

attachToolbar(noteSource);
attachToolbar(homeIntro);

function addItem(parent, item = {}) {
  if (parent.children.length >= 100) return alert("每个模块最多手动添加 100 个条目。");
  const row = createRow(parent, "item");
  const select = row.querySelector("[data-note]");
  const title = row.querySelector("[data-title]");
  const description = row.querySelector("[data-description]");
  select.add(new Option("普通条目 / 自定义链接", ""));
  for (const option of noteSelect.options) {
    if (option.value) select.add(new Option(option.text, option.value));
  }
  select.value = item.note || "";
  if (item.note && !select.value) select.add(new Option(item.note + ".md（缺失）", item.note, true, true));
  title.value = item.title || "";
  description.value = item.description || "";
  attachToolbar(description);
  row.querySelector("[data-url]").value = item.url || "";
  const visibility = row.querySelector("[data-visibility]");
  visibility.value = item.visibility || (item.hidden ? "admin" : "public");

  const updateSummary = bindSummary(row, title, () => catalog.get(select.value)?.title || select.value || "新条目");
  select.onchange = () => {
    updateSummary();
    const doc = catalog.get(select.value);
    title.required = !select.value;
    title.placeholder = doc?.title || select.value;
    description.placeholder = doc?.description || "";
    row.querySelector("[data-address]").hidden = !!select.value;
  };
  select.onchange();
  if (!item.title && !item.note) select.focus();
}

function addModule(block = { items: [] }) {
  if (moduleFields.children.length >= 24) return alert("最多添加 24 个模块。");
  const row = createRow(moduleFields, "module");
  const name = row.querySelector("[data-name]");
  name.value = block.title || "";
  bindSummary(row, name, () => "新模块");
  row.querySelector("[data-auto]").checked = !!block.autoNotes;
  row.dataset.layout = JSON.stringify(block.layout || {});
  row.querySelector("[data-stats]").checked = block.type === "stats";
  row.querySelector("[data-wide]").checked = !!block.wide;
  const items = row.querySelector("[data-items]");
  row.querySelector("[data-add]").onclick = () => addItem(items);
  block.items.forEach(item => addItem(items, item));
  if (!block.title) name.focus();
}

function readHomepageInputs() {
  const layout = JSON.parse(homeFields.dataset.layout || "{}");
  const preset = byId("home-preset").value;
  if (preset) layout.preset = preset;
  else delete layout.preset;
  return {
    layout,
    title: homeTitle.value.trim(),
    intro: homeIntro.value.trim(),
    githubUrl: homeGithub.value.trim(),
    modules: Array.from(moduleFields.children, block => ({
      title: block.querySelector("[data-name]").value.trim(),
      autoNotes: block.querySelector("[data-auto]").checked,
      layout: JSON.parse(block.dataset.layout || "{}"),
      ...(block.querySelector("[data-stats]").checked ? { type: "stats" } : {}),
      wide: block.querySelector("[data-wide]").checked,
      items: Array.from(block.querySelector("[data-items]").children, row => {
        const note = row.querySelector("[data-note]").value;
        return {
          title: row.querySelector("[data-title]").value.trim(),
          description: row.querySelector("[data-description]").value.trim(),
          url: note ? "" : row.querySelector("[data-url]").value.trim(),
          note,
          visibility: row.querySelector("[data-visibility]").value,
          hidden: row.querySelector("[data-visibility]").value !== "public",
        };
      }),
    })),
  };
}

function homepageDirty() {
  return Boolean(savedHomepage && JSON.stringify(readHomepageInputs()) !== JSON.stringify(savedHomepage));
}

async function loadHomepage() {
  if (homepageSha) return;
  homeMessage.hidden = supportsHomepageEditor;
  homeMessage.textContent = supportsHomepageEditor ? "" : "主页内容编辑需要新版 Cloudflare Worker。";
  if (!supportsHomepageEditor) return;
  const { settings, sha, supportsModules, supportsGuests } = await api("/homepage");
  if (!supportsModules || !supportsGuests) throw new Error("请先更新 Cloudflare Worker。");
  homepageSha = sha;
  fillHomepage(settings);
  savedHomepage = readHomepageInputs();
  homeFields.hidden = false;
  byId("home-actions").hidden = mode !== "homepage" || workspace.hidden;
}

function fillHomepage(settings) {
  homeFields.dataset.layout = JSON.stringify(settings.layout || {});
  byId("home-preset").value = settings.layout?.preset || "";
  homeTitle.value = settings.title;
  homeIntro.value = settings.intro;
  homeGithub.value = settings.githubUrl;
  moduleFields.replaceChildren();
  const modules = settings.modules || [
    { title: "项目", items: settings.projects },
    { title: "技术笔记", autoNotes: true, items: [] },
  ];
  modules.forEach(addModule);
}

function itemArticle(item) {
  const article = document.createElement("article");
  const heading = document.createElement("h3");
  const description = document.createElement("div");
  const url = mediaUrl(item.url);
  if (url) {
    const link = document.createElement("a");
    link.href = url;
    if (item.note) {
      link.dataset.readNote = "";
      link.dataset.noteSlug = item.note;
      if (item.restricted) article.dataset.hiddenNote = "";
    }
    link.textContent = item.title;
    heading.append(link);
  } else {
    heading.textContent = item.title;
  }
  if (item.showVisibility) {
    const label = document.createElement("small");
    label.textContent = item.guest ? " · 答题可见" : " · 仅管理员可见";
    heading.append(label);
  }
  description.className = "home-markdown project-description";
  description.dataset.homeMarkdown = "";
  description.textContent = item.description;
  article.append(heading, description);
  return article;
}

function renderHomepage(settings, includeEmpty = false) {
  byId("profile-title").textContent = settings.title;
  const intro = byId("profile-intro");
  intro.textContent = settings.intro;
  intro.hidden = !settings.intro;
  const github = byId("profile-github");
  const profileUrl = mediaUrl(settings.githubUrl);
  github.href = profileUrl || "#";
  github.hidden = !profileUrl;
  document.title = `个人主页 · ${settings.title}`;

  renderHomeMarkdown(intro.parentElement).catch(() => {});
  renderModules(settings.modules, true, false, settings.layout, includeEmpty);
}

function moduleSections(modules, authenticated, guest = false, includeEmpty = false) {
  const permissions = new Map();
  for (const block of modules) for (const item of block.items) {
    if (item.note && permissions.get(item.note) !== "admin" && item.hidden) {
      permissions.set(item.note, item.visibility || "admin");
    }
  }
  const sections = [];
  for (const block of modules) {
    const section = document.createElement("section");
    const heading = document.createElement("h2");
    section.dataset.layout = JSON.stringify(block.layout || {});
    section.classList.toggle("wide", !!block.wide);
    heading.textContent = block.title;
    section.append(heading);
    if (block.type === "stats") {
      const stats = document.createElement("traffic-card");
      if (authenticated && unlocked) stats.adminApi = path => api(path);
      section.append(stats);
    }
    const items = [...block.items];
    if (block.autoNotes) {
      const linked = new Set(items.map(item => item.note));
      for (const note of catalog.keys()) if (!linked.has(note)) items.push({ note });
    }
    for (const item of items) {
      const doc = catalog.get(item.note);
      if (item.note && !doc) continue;
      const entryLevel = permissions.get(item.note) || item.visibility || "public";
      const noteLevel = (guest ? doc?.access : doc?.visibility) || "public";
      const shared = ![entryLevel, noteLevel].includes("admin") && [entryLevel, noteLevel].includes("guest");
      const hidden = item.hidden || entryLevel !== "public" || noteLevel !== "public";
      if (hidden && !authenticated && !(guest && shared)) continue;
      section.append(itemArticle({
        note: item.note, showVisibility: authenticated && hidden, guest: shared, restricted: hidden, url: doc?.url || item.url,
        title: item.title || doc?.title || "",
        description: item.description || doc?.description || "",
      }));
    }
    if (includeEmpty || section.childElementCount > 1) sections.push(section);
  }
  return sections;
}

function applyPreset(board, preset) {
  board.dataset.preset = preset || "";
  board.querySelector(".module-index")?.remove();
  if (preset !== "docs") return;
  const nav = document.createElement("nav");
  nav.className = "module-index";
  nav.setAttribute("aria-label", "模块目录");
  for (const section of board.querySelectorAll(".home-grid > section")) {
    const link = document.createElement("button");
    link.type = "button";
    link.textContent = section.querySelector("h2").textContent;
    link.onclick = () => section.scrollIntoView({block: "start"});
    nav.append(link);
  }
  board.querySelector(".home-header").append(nav);
}

function layoutBoard() {
  const board = document.querySelector(".home-board");
  if (!board) return;
  const device = window.matchMedia?.("(max-width: 700px)").matches ? "mobile" : "desktop";
  let preset;
  try { preset = JSON.parse(board.querySelector(".home-header").dataset.layout)?.preset; } catch {}
  applyPreset(board, preset);
  let placed = false;
  for (const card of board.querySelectorAll(".home-header, .home-grid > section")) {
    let box;
    try { if (!preset) box = JSON.parse(card.dataset.layout || "{}")?.[device]; } catch {}
    card.classList.toggle("placed", !!box);
    if (!box) continue;
    placed = true;
    card.style.setProperty("--left", box.x / 100 + "%");
    card.style.setProperty("--top", box.y + "px");
    card.style.setProperty("--width", box.w / 100 + "%");
    card.style.setProperty("--height", box.h + "px");
  }
  board.classList.toggle("free-board", placed);
}

function renderModules(modules, authenticated, guest = false, layout = savedHomepage?.layout, includeEmpty = false) {
  const grid = document.querySelector(".home-grid");
  document.querySelector(".home-header").dataset.layout = JSON.stringify(layout || {});
  grid.replaceChildren(...moduleSections(modules, authenticated, guest, includeEmpty));
  layoutBoard();
  renderHomeMarkdown(grid).catch(() => {});
}

function renderPublishedHomepageMarkdown() {
  for (const section of [byId("profile-intro").parentElement, document.querySelector(".home-grid")]) {
    // The plain text stays readable if the renderer is unavailable.
    renderHomeMarkdown(section).catch(() => {});
  }
}

function openEditor(view = "notes") {
  mode = view;
  panel.dataset.mode = mode;
  const style = mode === "style";
  const home = mode === "homepage";
  byId("editor-title").textContent = style ? "设置" : home ? "编辑主页" : mode === "login" ? "登录" : "编辑笔记";
  contentViews.hidden = !styleTrigger || (!home && mode !== "notes");
  notesView.setAttribute("aria-pressed", String(mode === "notes"));
  homeView.setAttribute("aria-pressed", String(home));
  workspace.scrollTop = 0;
  byId("password-settings").hidden = !style;
  byId("home-actions").hidden = !home || homeFields.hidden || workspace.hidden;
  appearanceEditor.hidden = !style;
  guestSettings.hidden = !style;
  noteEditor.hidden = mode !== "notes";
  homeEditor.hidden = !home;
  if (!busy) {
    status.textContent = apiUrl ? "" : "编辑服务尚未启用。";
    status.removeAttribute("data-error");
  }
  if (!panel.open) panel.showModal();
  bringMusicToFront();
  if (!login.hidden) passwordInput.focus();
  else if (!workspace.hidden) {
    if (home) run(async () => {
      await loadHomepage();
      status.textContent = "";
    }, { focus: homeTitle });
    else (style ? byId("password-settings").querySelector("summary") : standaloneNote ? noteSource : noteSelect).focus({ preventScroll: true });
    if (style && supportsMediaLibrary && !mediaLoaded) run(async () => {
      await refreshMedia();
      status.textContent = "";
    });
  }
  scheduleNotePreview();
}

export function openNoteEditor(slug, trigger = editorTrigger) {
  if (busy || !noteName.test(slug || "") || (standaloneNote && slug !== standaloneNote)) return;
  if (unlocked && openNote !== slug && noteDirty() &&
      !confirm("切换文章会丢弃当前未保存的笔记草稿。继续吗？")) return;
  noteOpener = trigger;
  requestedNote = slug;
  openEditor("notes");
  if (unlocked && !workspace.hidden) {
    run(async () => {
      await loadRequestedNote();
      status.textContent = "";
    }, { focus: noteSource });
  }
}

function clearAudition() {
  audition.pause();
  audition.removeAttribute("src");
  audition.load();
  audition.hidden = true;
  auditionStatus.hidden = true;
}

const guestButton = byId("open-guest");
const guestSettings = byId("guest-settings");
const guestDialog = byId("guest-dialog");
const guestKey = "homepage-guest";
let guestSession, guestTimer;

function clearGuest() {
  clearTimeout(guestTimer);
  guestSession = null;
  try { sessionStorage.removeItem(guestKey); } catch {}
}

function leaveGuest() {
  clearGuest();
  location.reload();
}

async function guestRead(path) {
  const session = guestSession;
  if (!session || session.expires <= Date.now()) {
    leaveGuest();
    throw new Error("请重新答题。");
  }
  try {
    return await api("/guest" + path, undefined, "Guest " + session.token);
  } catch (error) {
    if (error.status === 401 || error.status === 403) leaveGuest();
    throw error;
  }
}

async function enterGuest(session) {
  guestSession = session;
  try {
    if (styleTrigger) {
      const { modules, layout } = await guestRead("/homepage");
      if (guestSession !== session || unlocked) return;
      renderModules(modules, false, true, layout);
    } else {
      const { content } = await guestRead("/notes/" + standaloneNote);
      if (guestSession !== session || unlocked) return;
      await renderHiddenNote(hiddenNoteBody, content);
      hiddenNoteBody.hidden = false;
      byId("print-note").hidden = false;
    }
    try { sessionStorage.setItem(guestKey, JSON.stringify(session)); } catch {}
    guestButton.textContent = "退出访客";
    guestButton.hidden = false;
    guestTimer = setTimeout(leaveGuest, Math.max(0, session.expires - Date.now()));
  } catch (error) {
    clearGuest();
    throw error;
  }
}

async function loadChallenge() {
  if (!guestButton || !apiUrl) return;
  try {
    const { question } = await api("/guest/question", undefined, "");
    if (unlocked || guestSession) return;
    byId("guest-prompt").textContent = question;
    guestButton.hidden = !question;
    guestButton.textContent = "访客答题";
  } catch { guestButton.hidden = true; }
}

guestButton?.addEventListener("click", () => {
  if (guestSession) return leaveGuest();
  guestDialog.showModal();
  byId("guest-answer").focus();
});
byId("guest-close").onclick = () => guestDialog.close();
guestDialog.onclose = () => byId("guest-answer").value = "";
byId("guest-form").onsubmit = async event => {
  event.preventDefault();
  const submit = event.target.querySelector("[type=submit]");
  submit.disabled = true;
  byId("guest-status").textContent = "正在验证…";
  try {
    const session = await api("/guest/unlock", { answer: byId("guest-answer").value }, "");
    if (!guestDialog.open || unlocked) return;
    await enterGuest(session);
    guestDialog.close();
  } catch (error) {
    byId("guest-status").textContent = error.message;
  } finally { submit.disabled = false; }
};
const passwordSettings = byId("password-settings");

function resetPasswordForm() {
  passwordSettings.reset();
  passwordSettings.querySelectorAll("input:not([type=checkbox])").forEach(field => field.type = "password");
}

byId("show-passwords").onchange = event => {
  passwordSettings.querySelectorAll("input:not([type=checkbox])").forEach(field => {
    field.type = event.target.checked ? "text" : "password";
  });
};

workspace.addEventListener("invalid", event => {
  for (let node = event.target.parentElement; node && node !== workspace; node = node.parentElement) {
    if (node.tagName === "DETAILS") node.open = true;
  }
}, true);

function encodeCredential(value) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(value)));
}

passwordSettings.onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const current = byId("current-password").value;
    const password = byId("new-password").value;
    if (password !== byId("confirm-password").value) throw new Error("两次输入的新密码不一致。");
    if (password === current) throw new Error("新密码不能与当前密码相同。");
    const result = await api("/admin/password", { password }, "Bearer " + encodeCredential(current));
    if (!result.ok) throw new Error("密码修改未确认，请重新登录检查。");
    credential = encodeCredential(password);
    resetPasswordForm();
    status.textContent = "管理员密码已更新，本页保持登录。";
  });
};

guestSettings.onsubmit = event => {
  event.preventDefault();
  run(async () => {
    await api("/guest/settings", {
      enabled: byId("guest-enabled").checked,
      question: byId("guest-question").value,
      answer: byId("guest-secret").value,
    });
    byId("guest-secret").value = "";
    status.textContent = "访客设置已保存，全球同步可能需要约一分钟。";
  });
};
if (guestButton) {
  let stored;
  try { stored = JSON.parse(sessionStorage.getItem(guestKey)); } catch {}
  if (stored?.expires > Date.now()) enterGuest(stored).catch(loadChallenge);
  else loadChallenge();
  window.addEventListener("pageshow", () => {
    if (guestSession && guestSession.expires <= Date.now()) leaveGuest();
  });
}
loginTrigger.addEventListener("click", () => {
  if (guestSession) return leaveGuest();
  openEditor("login");
});
editorTrigger.addEventListener("click", () => {
  if (standaloneNote) openNoteEditor(standaloneNote);
  else openEditor("notes");
});
byId("note-file-controls").hidden = Boolean(standaloneNote);
styleTrigger?.addEventListener("click", () => openEditor("style"));
notesView.addEventListener("click", () => openEditor("notes"));
homeView.addEventListener("click", () => openEditor("homepage"));
byId("close-editor").addEventListener("click", () => panel.close());
panel.addEventListener("close", () => {
  resetPasswordForm();
  bringMusicToFront();
  clearAudition();
  const trigger = editorTrigger.hidden ? loginTrigger : mode === "notes" ? noteOpener || editorTrigger :
    mode === "style" ? styleTrigger : editorTrigger;
  noteOpener = undefined;
  trigger?.focus({ preventScroll: true });
});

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
    credential = encodeCredential(passwordInput.value);
    passwordInput.value = "";

    run(async () => {
      try {
        if (standaloneNote) {
          if (unlocked) await api(`/notes/${encodeURIComponent(standaloneNote)}`);
          else await loadNote(standaloneNote);
        } else {
          const { notes } = await api("/notes");
          if (!unlocked) {
            noteSelect.replaceChildren(new Option("新建笔记", ""),
              ...notes.map((note) => new Option(note + ".md", note)));
            await loadNote("");
          }
        }
        if (!unlocked && styleTrigger) {
          const appearance = await api("/appearance");
          savedAppearance = {
            wallpaper: appearance.settings.wallpaper || "",
            motion: appearance.settings.motion ?? 100,
            dust: appearance.settings.dust !== false,
            follow: appearance.settings.follow !== false,
            backgroundColor: appearance.settings.backgroundColor,
            backgroundImage: appearance.settings.backgroundImage,
            backgroundImages: Array.isArray(appearance.settings.backgroundImages) ? appearance.settings.backgroundImages : [],
            backgroundFit: appearance.settings.backgroundFit === "contain" ? "contain" : "cover",
            glassTransparency: glassTransparency(appearance.settings.glassTransparency),
            tracks: appearance.settings.tracks,
          };
          byId("background-fit-settings").hidden = appearance.supportsBackgroundFit !== true;
          byId("glass-settings").hidden = appearance.supportsGlassTransparency !== true;
          supportsMediaLibrary = appearance.supportsMediaLibrary === true;
          supportsBackgroundPool = appearance.supportsBackgroundPool === true;
          supportsHomepageEditor = appearance.supportsHomepageEditor === true;
          byId("image-library").hidden = !supportsMediaLibrary;
          byId("audio-library").hidden = !supportsMediaLibrary;
          byId("background-pool").hidden = !supportsBackgroundPool;
          byId("image-file").multiple = supportsBackgroundPool;
          mediaAvailability.textContent = supportsMediaLibrary ? "" : "仓库素材选择与上传需要新版 Cloudflare Worker。";
          appearanceSha = appearance.sha;
          showAppearanceInputs(savedAppearance);
        }
        if (styleTrigger && !unlocked) {
          const config = await api("/guest/settings");
          byId("guest-enabled").checked = config.enabled;
          byId("guest-question").value = config.question;
        }
        if (mode === "notes" && requestedNote) await loadRequestedNote();
        if (styleTrigger && supportsHomepageEditor) await loadHomepage();
        if (hiddenNoteBody) await renderHiddenNote(hiddenNoteBody, savedNote);
        clearGuest();
        if (guestButton) guestButton.hidden = true;
        unlocked = true;
        workspace.hidden = false;
        byId("home-actions").hidden = mode !== "homepage" || homeFields.hidden;
        logout.hidden = false;
        login.hidden = true;
        updateEditorAccess(true);
        status.textContent = "已登录。";
        if (mode === "login") {
          panel.close();
          return;
        }
        scheduleNotePreview();
      } catch (error) {
        credential = "";
        throw error;
      }
      if (mode === "homepage") await loadHomepage();
      if (mode === "style" && supportsMediaLibrary && !mediaLoaded) await refreshMedia();
    }, { focus: mode === "style" ? backgroundColor : mode === "homepage" ? homeTitle : requestedNote ? noteSource : noteSelect });
  });

  logout.addEventListener("click", () => {
    if ((noteDirty() || appearanceDirty() || homepageDirty()) &&
        !confirm("退出编辑会丢弃本页未保存的修改。继续吗？")) return;
    showLogin();
    unlocked = false;
    guestSettings.reset();
    loadChallenge();
    requestedNote = standaloneNote || (noteOpener ? openNote : "");
    loadNote("");
    trackFields.replaceChildren();
    clearAudition();
    clearLocalMedia();
    mediaLoaded = false;
    if (savedAppearance) applyAppearance(savedAppearance);
    savedAppearance = undefined;
    appearanceSha = null;
    homepageSha = null;
    savedHomepage = undefined;
    homeFields.hidden = true;
    moduleFields.replaceChildren();
    setPreviewOpen(false);
    homePreview.replaceChildren();
    status.textContent = "已退出编辑。";
    passwordInput.focus();
  });

  window.addEventListener("beforeunload", (event) => {
    if (!unlocked || (!pageEditor?.dirty() && !noteDirty() && !appearanceDirty() && !homepageDirty())) return;
    event.preventDefault();
    event.returnValue = "";
  });

  byId("add-module").addEventListener("click", () => {
    byId("modules-section").open = true;
    addModule();
  });
  function setPreviewOpen(open) {
    homePreview.hidden = !open;
    byId("preview-home").textContent = open ? "收起预览" : "预览主页";
    byId("preview-home").setAttribute("aria-expanded", String(open));
  }
  async function previewHomepage() {
    const settings = readHomepageInputs();
    const heading = document.createElement("h3");
    heading.textContent = settings.title || "主页预览";
    const intro = document.createElement("div");
    intro.className = "home-markdown";
    intro.dataset.homeMarkdown = "";
    intro.textContent = settings.intro;
    const header = document.createElement("header");
    header.className = "home-header";
    header.append(heading, intro);
    const grid = document.createElement("div");
    grid.className = "home-grid";
    grid.append(...moduleSections(settings.modules, true));
    homePreview.replaceChildren(header, grid);
    applyPreset(homePreview, settings.layout.preset);
    await renderHomeMarkdown(homePreview);
    setPreviewOpen(true);
  }
  let homePreviewTimer;
  homeEditor.addEventListener("input", () => {
    if (homePreview.hidden) return;
    clearTimeout(homePreviewTimer);
    homePreviewTimer = setTimeout(() => {
      if (!homePreview.hidden) previewHomepage().catch(() => { status.textContent = "主页预览失败。"; });
    }, 150);
  });
  byId("preview-home").addEventListener("click", () => run(async () => {
    if (!homePreview.hidden) return setPreviewOpen(false);
    await previewHomepage();
    workspace.scrollTop = 0;
    status.textContent = "已开启主页实时预览。";
  }));
  async function publishHomepage(settings) {
    const result = await api("/homepage", { settings, sha: homepageSha });
    homepageSha = result.sha;
    savedHomepage = settings;
    renderHomepage(settings);
  }

  let pageEditor;
  async function startPageEditor() {
    if (!unlocked || busy || pageEditor) return;
    if (!savedHomepage) return openEditor("homepage");
    const module = await import("./page-editor.js").catch(() => null);
    if (!module) {
      openEditor("homepage");
      status.textContent = "页内编辑加载失败，已打开表单。";
      return;
    }
    if (!unlocked || busy || pageEditor) return;
    if (panel.open) panel.close();
    setPreviewOpen(false);
    const draft = readHomepageInputs();
    pageEditor = module.editPage(draft, catalog, {
      render: renderHomepage,
      publish: settings => homepageDirty() || JSON.stringify(settings) !== JSON.stringify(savedHomepage)
        ? publishHomepage(settings) : Promise.resolve(),
      finish(action) {
        pageEditor = null;
        if (action !== "cancel") fillHomepage(draft);
        renderHomepage(savedHomepage);
        if (action === "form" || action === "login") openEditor("homepage");
        if (action === "login") {
          showLogin();
          status.textContent = "请重新登录，主页草稿已保留。";
        }
      },
    });
  }
  byId("inline-edit")?.addEventListener("click", startPageEditor);
  byId("inline-switch").addEventListener("click", startPageEditor);

  homeEditor.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!homepageDirty()) {
      status.textContent = "主页没有待保存的修改。";
      return;
    }
    run(async () => {
      const settings = readHomepageInputs();
      await publishHomepage(settings);
      status.textContent = "主页已保存，GitHub Pages 部署后对访客生效。";
    });
  });

  noteSelect.addEventListener("change", () => {
    if (standaloneNote) return;
    const slug = noteSelect.value;
    noteSelect.value = openNote;
    if (noteDirty() && !confirm("切换文章会丢弃当前未保存的笔记草稿。继续吗？")) return;
    run(async () => {
      await loadNote(slug);
      status.textContent = slug ? `已载入 ${slug}.md。` : "请输入新笔记的文件名和正文。";
    });
  });

  byId("note-file").addEventListener("change", (event) => {
    if (standaloneNote) return;
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    if (!/\.(md|markdown)$/i.test(file.name) || !file.size || file.size > 256 * 1024) {
      status.textContent = "请选择不超过 256 KiB 的 Markdown 文件。";
      return;
    }
    if (noteDirty() && !confirm("导入会替换当前没有保存的内容。继续吗？")) return;
    run(async () => {
      let source;
      try {
        source = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      } catch {
        throw new Error("此文件不是 UTF-8 编码的 Markdown。");
      }
      const baseName = file.name.replace(/\.(md|markdown)$/i, "");
      const frontMatter = source.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
      const title = JSON.stringify(baseName);
      if (!frontMatter) source = `---\ntitle: ${title}\n---\n\n${source}`;
      else if (!/^title:[ \t]*\S/m.test(frontMatter[1])) {
        source = source.replace(/^---[ \t]*\r?\n/, `---\ntitle: ${title}\n`);
      }
      const slug = baseName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80).replace(/^-+|-+$/g, "");
      if (!openNote && slug && ![...noteSelect.options].some((option) => option.value === slug)) {
        noteSlug.value = slug;
      }
      noteSource.value = source;
      syncNoteHomeVisibility();
      scheduleNotePreview();
      status.textContent = "Markdown 已导入。检查文件名和正文后，可保存并发布。";
    }, { focus: noteSource });
  });

  previewButton.addEventListener("click", () => {
    const visible = notePreviewPane.hidden;
    notePreviewPane.hidden = !visible;
    previewButton.setAttribute("aria-expanded", String(visible));
    previewButton.textContent = visible ? "关闭预览" : "打开预览";
    scheduleNotePreview();
  });

  noteSource.addEventListener("input", () => {
    syncNoteHomeVisibility();
    scheduleNotePreview(180);
  });
  noteVisibility.addEventListener("change", () => {
    noteSource.value = setNoteHomeVisibility(noteSource.value, noteVisibility.value);
  });

  noteSource.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (!busy) noteEditor.requestSubmit();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey ||
        event.isComposing || event.keyCode === 229 || !smartNotes.checked ||
        noteSource.selectionStart !== noteSource.selectionEnd) return;
    const change = markdownContinuation(noteSource.value, noteSource.selectionStart);
    if (!change) return;
    event.preventDefault();
    noteSource.setSelectionRange(change.start, change.end);
    // Native insertion keeps the completion in the browser's undo history.
    const command = change.text ? "insertText" : "delete";
    if (!document.execCommand(command, false, change.text)) {
      noteSource.setRangeText(change.text, change.start, change.end);
      scheduleNotePreview(180);
    }
    const caret = change.start + change.caret;
    noteSource.setSelectionRange(caret, caret);
  });

  noteEditor.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!noteDirty()) {
      status.textContent = "当前笔记没有待保存的修改。";
      return;
    }
    if (standaloneNote && openNote !== standaloneNote) return;
    const slug = standaloneNote || noteSlug.value;
    const content = noteSource.value;
    run(async () => {
      const result = await api(`/notes/${encodeURIComponent(slug)}`, { content, sha: noteSha });
      noteSha = result.sha;
      savedNote = content;
      if (hiddenNoteBody) await renderHiddenNote(hiddenNoteBody, content);
      if (!openNote) {
        noteSelect.add(new Option(slug + ".md", slug));
        for (const select of moduleFields.querySelectorAll("[data-note]")) {
          select.add(new Option(slug + ".md", slug));
        }
      }
      if (styleTrigger) {
        const header = content.match(frontMatter)?.[0] || "";
        const field = key => header.match(new RegExp("^" + key + ":[ \\t]*(.*)$", "m"))?.[1].trim().replace(/^["']|["']$/g, "");
        catalog.set(slug, {
          title: field("title") || slug, description: field("description") || "",
          visibility: noteHomeVisibility(content), access: noteHomeVisibility(content), url: "/notes/" + slug + "/",
        });
        if (savedHomepage) renderModules(savedHomepage.modules, true);
      }
      openNote = slug;
      noteSelect.value = slug;
      noteSlug.readOnly = true;
      publishedNote.href = new URL(`notes/${encodeURIComponent(slug)}/`, new URL(panel.dataset.homeUrl, location.href));
      publishedNote.hidden = false;
      status.textContent = "笔记已保存（" + noteVisibility.selectedOptions[0].textContent + "）。部署后自动更新收录列表。";
    });
  });

  byId("add-track").addEventListener("click", () => addTrack());
  motion.addEventListener("input", updateWallpaperControls);
  wallpaper.addEventListener("change", updateWallpaperControls);
  document.addEventListener("wallpaper-error", () => {
    status.textContent = "动态背景加载失败，已使用静态背景。";
  });
  const exitPreview = () => {
    if (!panel.classList.contains("wallpaper-view")) return;
    panel.classList.remove("wallpaper-view");
    byId("wallpaper-preview").focus();
  };
  byId("wallpaper-preview").onclick = async () => {
    await appearanceReady;
    if (!panel.open || !wallpaper.value) return;
    setWallpaper(readAppearanceInputs(), previewUrl);
    panel.classList.add("wallpaper-view");
    byId("wallpaper-return").focus();
    status.textContent = "正在预览动态背景，尚未发布。";
  };
  byId("wallpaper-return").onclick = exitPreview;
  panel.addEventListener("cancel", event => {
    if (panel.classList.contains("wallpaper-view")) {
      event.preventDefault();
      exitPreview();
    }
  });
  panel.addEventListener("close", exitPreview);
  document.addEventListener("wallpaper-error", exitPreview);
  byId("wallpaper-file").onchange = event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    run(async () => {
      if (file.size > 12 * 1024 * 1024) throw new Error("动态壁纸最大 12 MiB。");
      const blob = importWallpaper(await file.text());
      const name = file.name.replace(/\.html?$/i, "") + ".rig";
      status.textContent = "正在上传动画数据…";
      const result = await api("/media/wallpaper?name=" + encodeURIComponent(name), blob);
      const previous = localMedia.get(result.url);
      if (previous) URL.revokeObjectURL(previous);
      localMedia.set(result.url, URL.createObjectURL(blob));
      addMediaOption(wallpaper, result);
      wallpaper.value = result.url;
      updateWallpaperControls();
      status.textContent = "壁纸已上传。预览后点击「保存背景和音乐」发布。";
    });
  };
  repoImage.addEventListener("change", () => {
    if (!repoImage.value) return;
    backgroundImage.value = repoImage.value;
    showBackgroundPreview();
  });
  byId("use-repo-audio").addEventListener("click", () => {
    if (repoAudio.value) addSelectedAudio(repoAudio.value, repoAudio.selectedOptions[0].text);
  });
  byId("add-background").addEventListener("click", () => {
    const message = addBackground(backgroundImage.value.trim());
    status.toggleAttribute("data-error", Boolean(message));
    status.textContent = message || "已加入随机背景列表。";
  });
  byId("image-file").addEventListener("change", (event) => uploadFiles(event.currentTarget, "image", 8));
  byId("audio-file").addEventListener("change", (event) => uploadFiles(event.currentTarget, "audio", 16));
  byId("refresh-media").addEventListener("click", () => run(async () => {
    await refreshMedia();
    status.textContent = "已刷新仓库素材。";
  }));
  backgroundColor.addEventListener("input", showBackgroundPreview);
  backgroundImage.addEventListener("change", showBackgroundPreview);
  backgroundFit.addEventListener("change", showBackgroundPreview);
  glassSlider.addEventListener("input", () => {
    glassValue.value = `${glassSlider.value}%`;
    applyGlassTransparency(Number(glassSlider.value));
  });
  byId("background-preview").addEventListener("error", () => {
    const feedback = byId("background-preview-status");
    feedback.hidden = false;
    feedback.textContent = "背景图加载失败，请检查图片直链。";
    byId("background-preview").hidden = true;
  });
  colorPresets.forEach((button) => button.addEventListener("click", () => {
    backgroundColor.value = button.dataset.color;
    showBackgroundPreview();
  }));
  byId("clear-background").addEventListener("click", () => {
    backgroundImage.value = "";
    showBackgroundPreview();
  });
  byId("restore-appearance").addEventListener("click", () => {
    clearAudition();
    showAppearanceInputs(savedAppearance);
    applyAppearance(savedAppearance);
    status.textContent = "已恢复上次保存的背景和播放列表。";
  });
  byId("preview-appearance").addEventListener("click", () => {
    const settings = validatedAppearance();
    if (!settings) return;
    run(async () => {
      await appearanceReady;
      applyAppearance(settings, previewUrl);
      showBackgroundPreview();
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
      applyAppearance(settings, previewUrl);
      showBackgroundPreview();
      status.textContent = "背景和音乐已保存，站点部署后对访客生效。";
    });
  });
}

if (location.hash === "#style" && styleTrigger) openEditor("style");
else if (requestedNote || location.hash === "#editor") {
  const slug = standaloneNote || requestedNote;
  if (slug) openNoteEditor(slug);
  else openEditor("notes");
}
if (styleTrigger) {
  layoutBoard();
  window.matchMedia?.("(max-width: 700px)").addEventListener("change", () => {
    if (!document.body.classList.contains("direct-mode") || document.body.classList.contains("direct-preview")) layoutBoard();
  });
  renderPublishedHomepageMarkdown();
}
else applyBBCode(document.querySelector("article.markdown:not(#hidden-note-body)"));
