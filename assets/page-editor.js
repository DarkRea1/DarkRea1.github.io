import { startLayout } from "./free-layout.js";

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function button(label, action, hint = label) {
  const el = element("button", "", label);
  el.type = "button";
  el.title = hint;
  el.setAttribute("aria-label", hint);
  el.onclick = action;
  return el;
}

function field(model, key, label, limit, multiline = false) {
  const input = element(multiline ? "textarea" : "input", "direct-" + key);
  input.value = model[key] || "";
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  input.maxLength = limit;
  if (multiline) input.rows = 2;
  input.oninput = () => { model[key] = input.value; };
  return input;
}

function check(model, key, text, change) {
  const label = element("label");
  const input = element("input");
  input.type = "checkbox";
  input.checked = model[key];
  input.onchange = () => {
    model[key] = input.checked;
    change();
  };
  label.append(input, text);
  return label;
}

function move(array, from, to) {
  if (to < 0 || to >= array.length || from === to) return;
  array.splice(to, 0, array.splice(from, 1)[0]);
}

export function editPage(draft, catalog, {render, publish, finish}) {
  const original = JSON.stringify(draft);
  const dirty = () => original !== JSON.stringify(draft);
  const header = document.querySelector(".home-header");
  const board = header.parentElement;
  const grid = document.querySelector(".home-grid");
  const profile = element("div", "direct-profile");
  const bar = element("div", "direct-bar");
  const message = element("span", "direct-status");
  message.setAttribute("role", "status");
  let preview = false, endLayout;
  const actions = element("div", "layout-actions");
  const arrange = button("自由布局", () => {
    if (endLayout) {
      stopLayout();
      draw();
    } else {
      document.body.classList.add("direct-preview");
      arrange.textContent = "编辑内容";
      arrange.setAttribute("aria-label", "编辑内容");
      add.hidden = true;
      preset.hidden = true;
      endLayout = startLayout(board, draft, render, message, actions);
    }
  });
  function stopLayout() {
    endLayout?.();
    endLayout = null;
    preset.hidden = false;
    arrange.textContent = "自由布局";
    arrange.setAttribute("aria-label", "自由布局");
    document.body.classList.remove("direct-preview");
    add.hidden = false;
  }
  let returnToLayout = false;
  const previewButton = button("预览", () => {
    if (!preview) returnToLayout = !!endLayout;
    stopLayout();
    preview = !preview;
    document.body.classList.toggle("direct-preview", preview);
    previewButton.textContent = preview ? "继续编辑" : "预览";
    previewButton.setAttribute("aria-label", previewButton.textContent);
    arrange.hidden = preview || !!preset.value;
    if (preview) render(draft);
    else if (returnToLayout) arrange.click();
    else draw();
  });
  function close(action) {
    stopLayout();
    document.body.classList.remove("direct-mode", "direct-preview");
    board.inert = false;
    bar.remove();
    profile.remove();
    finish(action);
  }
  const save = button("保存并发布", async () => {
    const settings = JSON.parse(JSON.stringify(draft), (_, value) => typeof value === "string" ? value.trim() : value);
    bar.inert = board.inert = true;
    message.textContent = "正在保存…";
    try {
      await publish(settings);
      Object.assign(draft, settings);
      close("saved");
      const toast = element("div", "direct-toast", "主页已保存，部署后对访客生效。");
      toast.setAttribute("role", "status");
      document.body.append(toast);
      setTimeout(() => toast.remove(), 4000);
    } catch (error) {
      if (error.status === 401) close("login");
      else message.textContent = error.message || "保存失败，请重试。";
    } finally {
      bar.inert = board.inert = false;
    }
  });
  save.className = "direct-save";
  const add = button("＋ 模块", () => {
    if (draft.modules.length >= 24) return alert("主页最多 24 个模块。");
    draft.modules.push({title:"", autoNotes:false, wide:false, items:[]});
    draw();
    grid.lastElementChild.querySelector("input").focus();
  });
  add.className = "direct-add";
  const preset = document.getElementById("home-preset").cloneNode(true);
  preset.removeAttribute("id");
  preset.setAttribute("aria-label", "主页模板");
  preset.value = draft.layout?.preset || "";
  arrange.hidden = !!preset.value;
  preset.onchange = () => {
    returnToLayout = false;
    if (preset.value) draft.layout.preset = preset.value;
    else delete draft.layout.preset;
    if (!preview) previewButton.click();
    else render(draft);
    message.textContent = "切换模板预览，保存后生效";
  };
  bar.append(message, actions, preset, add, arrange, previewButton, button("表单编辑", () => close("form")),
    button("取消", () => {
      if (!dirty() || confirm("丢弃本次页内编辑的修改？")) close("cancel");
    }), save);
  document.body.classList.add("direct-mode");
  board.before(bar);
  profile.append(field(draft,"title","主页名称",80), field(draft,"intro","个人简介 · Markdown / BBCode",240,true),
    field(draft,"githubUrl","GitHub 链接",2048));
  header.append(profile);

  function entry(block, item, index) {
    const row = element("article","direct-item");
    const doc = catalog.get(item.note);
    const tools = element("div","direct-tools");
    const select = element("select");
    select.setAttribute("aria-label","可见范围");
    select.add(new Option("公开","public"));
    select.add(new Option("答题可见","guest"));
    select.add(new Option("仅管理员","admin"));
    select.value = item.visibility;
    select.onchange = () => {
      item.visibility = select.value;
      item.hidden = select.value !== "public";
    };
    const shift = delta => { move(block.items,index,index+delta); draw(); };
    tools.append(select,button("↑",()=>shift(-1),"条目上移"),button("↓",()=>shift(1),"条目下移"),
      button("移除",()=>{ block.items.splice(index,1); draw(); },"移除条目"));
    row.append(field(item,"title",doc?.title || "条目标题",120),
      field(item,"description",doc?.description || "简介 · Markdown / BBCode",360,true));
    if (item.note) row.append(element("small","",item.note + ".md · 沿用更严格的权限"));
    else row.append(field(item,"url","链接（可选）",2048));
    row.append(tools);
    return row;
  }

  function draw() {
    board.dataset.preset = "";
    header.querySelector(".module-index")?.remove();
    board.classList.remove("free-board");
    header.classList.remove("placed");
    message.textContent = preset.value ? "点击文字修改 · 预览查看模板效果" : "点击文字修改 · 选择自由布局调整位置和大小";
    grid.replaceChildren();
    draft.modules.forEach((block,index) => {
      const section = element("section",block.wide ? "wide" : "");
      const tools = element("div","direct-tools");
      const shift = target => {
        move(draft.modules,index,target);
        draw();
        grid.children[draft.modules.indexOf(block)].scrollIntoView({block:"nearest"});
      };
      tools.append(button("←",()=>shift(index-1),"模块前移"),button("→",()=>shift(index+1),"模块后移"),
        button("移除",()=>{
          if (confirm("移除模块及其条目？笔记文件会保留。")) {
            draft.modules.splice(index,1);
            draw();
          }
        },"移除模块"));
      section.append(tools,field(block,"title","模块名称",80));
      if (block.type === "stats") section.append(element("small","","自动统计全站访问 · 北京时间每日零点切换"));
      block.items.forEach((item,i)=>section.append(entry(block,item,i)));
      const addItem = note => {
        if (block.items.length >= 100) return alert("每个模块最多 100 个手动条目。");
        block.items.push({note, title:"", description:"", url:"", visibility:"public", hidden:false});
        draw();
        const rows = grid.children[index].querySelectorAll(".direct-item");
        rows[rows.length-1].querySelector("input").focus();
      };
      const footer = element("div","direct-tools");
      footer.append(button("＋ 条目",()=>addItem("")),check(block,"autoNotes","自动收录笔记",draw));
      section.append(footer);
      if (block.autoNotes) {
        const linked = new Set(block.items.map(i=>i.note));
        for (const [slug,doc] of catalog) {
          if (linked.has(slug)) continue;
          const line = element("div","direct-note");
          line.append(element("span","",doc.title),button("改展示文字",()=>addItem(slug),"自定义首页标题与简介，原笔记不变"));
          section.append(line);
        }
      }
      grid.append(section);
    });
  }
  draw();
  window.scrollTo(0,0);
  return {dirty};
}
