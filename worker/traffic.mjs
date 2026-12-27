const DAY = 86400000;
const OFFSET = 8 * 3600000;
const dayKey = ms => new Date(ms + OFFSET).toISOString().slice(0, 10);

function mask(ip) {
  if (ip.includes(":")) {
    const parts = ip.split(":");
    return (parts[0] || "0") + ":" + (parts[1] || "0") + ":…";
  }
  return ip.replace(/\.\d+$/, ".*");
}

// A single SQLite object keeps each visit and its two daily unique counts atomic.
export class Traffic {
  constructor(ctx) {
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS config(salt TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS daily(day TEXT PRIMARY KEY, views INTEGER, visitors INTEGER, ips INTEGER);
      CREATE TABLE IF NOT EXISTS visitors(day TEXT, id TEXT, PRIMARY KEY(day,id));
      CREATE TABLE IF NOT EXISTS networks(day TEXT, id TEXT, masked TEXT, hits INTEGER, last INTEGER, PRIMARY KEY(day,id));
    `);
    this.salt = this.sql.exec("SELECT salt FROM config").toArray()[0]?.salt || crypto.randomUUID();
    this.sql.exec("INSERT OR IGNORE INTO config VALUES (?)",this.salt);
  }

  async alarm() {
    const now = Date.now();
    const cutoff = dayKey(now - 29 * DAY);
    for (const table of ["daily", "visitors", "networks"]) {
      this.sql.exec("DELETE FROM " + table + " WHERE day < ?", cutoff);
    }
    if (this.sql.exec("SELECT 1 FROM daily LIMIT 1").toArray().length) {
      await this.storage.setAlarm((Math.floor((now + OFFSET) / DAY) + 1) * DAY - OFFSET);
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const now = Date.now();
    const today = dayKey(now);
    const first = dayKey(now - 29 * DAY);
    if (url.pathname === "/visit") {
      const { ip, visitor } = await request.json();
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(this.salt),
        {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
      const hash = async value => {
        const bytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(today + ":" + value));
        return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,"0")).join("");
      };
      const [network, browser] = await Promise.all([hash(ip), hash(visitor || "fallback:" + ip)]);
      this.storage.transactionSync(() => {
        const unique = this.sql.exec("INSERT OR IGNORE INTO visitors VALUES (?,?)",today,browser).rowsWritten;
        const hits = this.sql.exec(`INSERT INTO networks VALUES (?,?,?,1,?)
          ON CONFLICT(day,id) DO UPDATE SET hits=hits+1,last=MAX(last,excluded.last) RETURNING hits`,
          today,network,mask(ip),now).one().hits;
        this.sql.exec(`INSERT INTO daily VALUES (?,1,?,?)
          ON CONFLICT(day) DO UPDATE SET views=views+1,visitors=visitors+excluded.visitors,ips=ips+excluded.ips`,
          today,unique ? 1 : 0,hits === 1 ? 1 : 0);
      });
      if (await this.storage.getAlarm() === null) {
        await this.storage.setAlarm((Math.floor((now + OFFSET) / DAY) + 1) * DAY - OFFSET);
      }
    }
    const days = this.sql.exec("SELECT * FROM daily WHERE day BETWEEN ? AND ? ORDER BY day DESC",first,today).toArray();
    const result = {today,first,days};
    if (url.pathname === "/details") {
      const day = url.searchParams.get("day") || today;
      const offset = Math.max(0, Math.min(1000000, parseInt(url.searchParams.get("offset"),10) || 0));
      result.networks = day >= first && day <= today ? this.sql.exec(
        "SELECT masked,hits,last FROM networks WHERE day=? ORDER BY hits DESC,last DESC,id LIMIT 25 OFFSET ?",day,offset
      ).toArray() : [];
    }
    return Response.json(result);
  }
}
