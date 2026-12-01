import { appearanceReady, applyAppearance } from "./appearance.js";

const byId = (id) => document.getElementById(id);
const panel = byId("editor");
const status = byId("editor-status");
const login = byId("editor-login");
const workspace = byId("editor-workspace");
const passwordInput = byId("editor-password");
const noteSelect = byId("note-select");
const noteSlug = byId("note-slug");
const noteSource = byId("note-source");
const appearanceEditor = byId("appearance-editor");
const trackFields = byId("track-fields");
const targetNote = new URLSearchParams(location.search).get("edit");
const template = '---\ntitle: "笔记标题"\n---\n# 笔记标题\n\n';
const buttons = [...workspace.querySelectorAll("button"), login.querySelector("button")];

let credential = "";
let openNote = "";
let noteSha = null;
let savedNote = template;
let appearanceSha = null;
let savedAppearance;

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

async function api(path, data) {
  const response = await fetch(apiUrl + path, {
    method: data === undefined ? "GET" : "PUT",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${credential}`,
      ...(data === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const result = await response.json().catch(() => {
    throw new Error("编辑服务返回了异常响应。请确认 Worker 部署地址。");
  });
  if (!response.ok) throw new Error(result.error || "编辑服务请求失败。");
  return result;
}

async function run(action) {
  const fields = [
    ...buttons, ...workspace.querySelectorAll("fieldset"), passwordInput,
    ...trackFields.querySelectorAll("button"),
  ];
  fields.forEach((field) => { field.disabled = true; });
  status.textContent = "处理中…";
  try {
    await action();
  } catch (error) {
    status.textContent = error instanceof TypeError
      ? "无法连接编辑服务，请检查部署地址和网络连接。"
      : error.message;
  } finally {
    fields.forEach((field) => { field.disabled = false; });
  }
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

function showAppearanceInputs(settings) {
  byId("background-color").value = settings.backgroundColor;
  byId("background-image").value = settings.backgroundImage;
  trackFields.replaceChildren();
  settings.tracks.forEach(addTrack);
}

if (location.hash === "#editor" || targetNote) panel.open = true;
if (!apiUrl) {
  status.textContent = "编辑服务尚未启用。";
} else {
  login.hidden = false;

  login.addEventListener("submit", (event) => {
    event.preventDefault();
    const bytes = new TextEncoder().encode(passwordInput.value);
    credential = btoa(String.fromCharCode(...bytes));
    passwordInput.value = "";
    run(async () => {
      try {
        const { notes } = await api("/notes");
        const appearance = await api("/appearance");
        noteSelect.replaceChildren(new Option("新建笔记", ""),
          ...notes.map((note) => new Option(note + ".md", note)));
        await loadNote(notes.includes(targetNote) ? targetNote : "");
        savedAppearance = appearance.settings;
        appearanceSha = appearance.sha;
        showAppearanceInputs(savedAppearance);
        workspace.hidden = false;
        login.hidden = true;
        status.textContent = "编辑已解锁。保存会提交到 GitHub，公开页面将在部署后更新。";
      } catch (error) {
        credential = "";
        throw error;
      }
    });
  });

  byId("editor-logout").addEventListener("click", () => {
    credential = "";
    noteSource.value = "";
    noteSlug.value = "";
    savedNote = template;
    noteSha = null;
    appearanceSha = null;
    openNote = "";
    trackFields.replaceChildren();
    if (savedAppearance) applyAppearance(savedAppearance);
    savedAppearance = undefined;
    workspace.hidden = true;
    login.hidden = false;
    status.textContent = "已退出编辑。";
  });

  noteSelect.addEventListener("change", () => {
    const slug = noteSelect.value;
    noteSelect.value = openNote;
    if ((noteSource.value !== savedNote || (!openNote && noteSlug.value)) &&
        !confirm("切换文章会丢弃当前未保存的笔记草稿。继续吗？")) return;
    run(async () => {
      await loadNote(slug);
      status.textContent = slug ? `已载入 ${slug}.md。` : "请输入新笔记的文件名和正文。";
    });
  });

  byId("note-editor").addEventListener("submit", (event) => {
    event.preventDefault();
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
      status.textContent = "笔记已保存到 GitHub，等待站点部署。";
    });
  });

  byId("add-track").addEventListener("click", () => addTrack());
  byId("preview-appearance").addEventListener("click", async () => {
    if (!appearanceEditor.reportValidity()) return;
    await appearanceReady;
    applyAppearance(readAppearanceInputs());
    status.textContent = "已在当前页面预览。";
  });
  appearanceEditor.addEventListener("submit", (event) => {
    event.preventDefault();
    const settings = readAppearanceInputs();
    run(async () => {
      const result = await api("/appearance", { settings, sha: appearanceSha });
      appearanceSha = result.sha;
      savedAppearance = settings;
      await appearanceReady;
      applyAppearance(settings);
      status.textContent = "背景和音乐已保存到 GitHub，等待站点部署。";
    });
  });
}
