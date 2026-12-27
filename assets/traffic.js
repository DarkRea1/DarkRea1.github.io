const base = document.getElementById("editor")?.dataset.apiUrl;
const DAY = 86400000;
const dateAt = (day, offset) => new Date(Date.parse(day) + offset * DAY).toISOString().slice(0,10);
let result, pending;
const updates = new EventTarget();

function browserId() {
  const day = new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  try {
    const key = "daily-visitor";
    let stored = JSON.parse(localStorage.getItem(key));
    if (stored?.day !== day || !/^[a-f0-9-]{36}$/i.test(stored.id)) {
      stored = {day,id:crypto.randomUUID()};
      localStorage.setItem(key,JSON.stringify(stored));
    }
    return stored.id;
  } catch { return ""; }
}

async function request(count) {
  const response = await fetch(base + (count ? "/visit" : "/stats"), {
    method:count ? "POST" : "GET",
    body:count ? JSON.stringify({visitor:browserId()}) : undefined,
    credentials:"omit", cache:"no-store", referrerPolicy:"no-referrer",
    signal:AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error();
  return response.json();
}

export function refreshTraffic(count = false) {
  if (!base) return;
  if (pending && !count) return pending;
  const current = pending = request(count);
  current.then(data => {
    if (pending === current && Array.isArray(data.days)) result = data;
  }).catch(()=>{}).finally(()=>{
    if (pending !== current) return;
    pending = null;
    updates.dispatchEvent(new Event("change"));
  });
}

function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  el.textContent = text || "";
  return el;
}

function action(text, run) {
  const btn = node("button", text);
  btn.type = "button";
  btn.onclick = run;
  return btn;
}

class TrafficCard extends HTMLElement {
  connectedCallback() {
    this.changed = () => {
      if (!this.querySelector("details[open]") || this.lastDay !== result?.today) this.draw();
    };
    updates.addEventListener("change", this.changed);
    this.draw();
  }
  disconnectedCallback() {
    updates.removeEventListener("change", this.changed);
    this.replaceChildren();
  }
  draw() {
    const old = this.lastDay;
    const reload = action("刷新", () => {
      this.querySelector("details")?.removeAttribute("open");
      reload.disabled = true;
      refreshTraffic();
    });
    if (!result) {
      this.replaceChildren(node("span",pending ? "统计加载中…" : "统计暂时不可用"),reload);
      return;
    }
    const { today,days,first } = result;
    if (!this.day || this.day === old || this.day < first) this.day = today;
    this.lastDay = today;
    const choose = day => { this.day = day; this.draw(); };
    const controls = node("div","","traffic-controls");
    const date = node("input");
    date.type = "date";
    date.min = first;
    date.max = today;
    date.value = this.day;
    date.setAttribute("aria-label","统计日期");
    date.onchange = () => choose(date.validity.valid && date.value ? date.value : today);
    const previous = action("前一天",()=>choose(dateAt(this.day,-1)));
    previous.disabled = this.day <= first;
    controls.append(date,previous,action("今天",()=>choose(today)),reload);
    const metrics = node("div","","traffic-metrics");
    const record = days.find(item=>item.day === this.day);
    for (const [label,key] of [["独立访客","visitors"],["独立 IP","ips"],["浏览次数","views"]]) {
      const cell = node("div",label);
      cell.append(node("strong",(record?.[key] || 0).toLocaleString("zh-CN")));
      metrics.append(cell);
    }
    const week = node("div","","traffic-week");
    const history = Array.from({length:7},(_,i)=>dateAt(this.day,i-6)).filter(d=>d>=first);
    const values = history.map(day=>days.find(item=>item.day===day)?.visitors || 0);
    const max = Math.max(1,...values);
    history.forEach((day,i)=>{
      const btn = action("",()=>choose(day));
      btn.title = day + " · 独立访客 " + values[i];
      const bar = node("i");
      bar.style.height = (2+values[i]*36/max)+"px";
      btn.append(node("span",String(values[i])),bar,node("span",day.slice(5)));
      week.append(btn);
    });
    const hint = node("small","北京时间 · 近 30 日可查 · 按浏览器去重，IP 脱敏统计");
    this.replaceChildren(controls,metrics,node("small","独立访客趋势"),week,hint);
    if (this.adminApi) {
      const details = node("details");
      const list = node("div","","traffic-addresses");
      details.append(node("summary","IP 明细（仅管理员）"),list);
      details.ontoggle = () => { if (details.open) this.loadPage(list,0); };
      this.append(details);
    }
  }
  async loadPage(list,offset) {
    list.textContent = "正在加载…";
    try {
      const data = await this.adminApi("/stats/details?day="+this.day+"&offset="+offset);
      if (!list.isConnected) return;
      const table = node("table");
      const heading = table.insertRow();
      for (const title of ["脱敏 IP","浏览次数","最近访问"]) heading.append(node("th",title));
      for (const item of data.networks) {
        const row = table.insertRow();
        row.insertCell().textContent = item.masked;
        row.insertCell().textContent = item.hits;
        row.insertCell().textContent = new Date(item.last+8*3600000).toISOString().slice(11,19);
      }
      list.replaceChildren(data.networks.length ? table : node("span","当天暂无访问记录"));
      if (offset) list.append(action("上一页",()=>this.loadPage(list,offset-25)));
      if (offset+25 < data.days.find(row=>row.day===this.day)?.ips) {
        list.append(action("下一页",()=>this.loadPage(list,offset+25)));
      }
    } catch { list.textContent = "明细加载失败，请重新登录后重试。"; }
  }
}
customElements.define("traffic-card",TrafficCard);
refreshTraffic(true);
setInterval(()=>{
  if (!document.hidden && document.querySelector("traffic-card")) refreshTraffic();
}, 60000);
document.addEventListener("visibilitychange",()=>{
  if (!document.hidden && document.querySelector("traffic-card")) refreshTraffic();
});
