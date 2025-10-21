import express from "express";
import fs from "fs";
import path from "path";
import puppeteer from "puppeteer";
import { fileURLToPath } from "url";
import { siftHtml } from "./siftHtml.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const logger = {
  info: (...a) => console.log("[INFO]", ...a),
  warn: (...a) => console.warn("[WARN]", ...a),
  error: (...a) => console.error("[ERROR]", ...a),
};

const app = express();
app.use(express.static(path.join(__dirname, "public")));

const STORES = [
  {
    name: "psa",
    url: "https://www.ebay.com/sch/i.html?_dkr=1&iconV2Request=true&_blrs=recall_filtering&_ssn=psa&store_name=psa&_sop=1&_oac=1&LH_Auction=1&_ipg=240",
  },
  {
    name: "probstein123",
    url: "https://www.ebay.com/sch/i.html?_dkr=1&iconV2Request=true&_blrs=recall_filtering&_ssn=probstein123&store_cat=0&store_name=probstein123&_sop=1&_oac=1&LH_Auction=1&_ipg=240",
  },
  {
    name: "zandgemporium",
    url: "https://www.ebay.com/sch/i.html?_dkr=1&iconV2Request=true&_blrs=recall_filtering&_ssn=zandgemporium&store_name=zandgemporium&_sop=1&_oac=1&LH_Auction=1&_ipg=240",
  },
];

const DATA_DIR = path.join(__dirname, "public", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

const SCRAPE_INTERVAL_MS = 480000;        // 8 min for hot pages
const DEEP_SCRAPE_INTERVAL_MS = 10800000;  // 3 hr deep scrape
const MAX_PAGES = 50;

const PROXY_FILE = path.join(__dirname, "proxies.txt");
let PROXIES = fs.existsSync(PROXY_FILE)
  ? fs.readFileSync(PROXY_FILE, "utf8").split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  : [];
logger.info(`Loaded ${PROXIES.length} proxies from proxies.txt`);
let proxyIndex = 0;
const nextProxy = () => PROXIES.length ? PROXIES[(proxyIndex++) % PROXIES.length] : null;

function parseProxy(urlStr) {
  if (!urlStr) return null;
  try {
    return new URL(urlStr.includes("://") ? urlStr : "http://" + urlStr);
  } catch {
    return null;
  }
}

function parseTimeToSeconds(t) {
  if (!t) return Infinity;
  const h = parseInt((t.match(/(\d+)\s*h/i) || [])[1] || 0);
  const m = parseInt((t.match(/(\d+)\s*m/i) || [])[1] || 0);
  const s = parseInt((t.match(/(\d+)\s*s/i) || [])[1] || 0);
  return h * 3600 + m * 60 + s;
}

function extractItemId(url) {
  const m = (url || "").match(/\/itm\/(\d+)/i);
  return m ? m[1] : null;
}

async function fetchHtmlWithProxy(targetUrl, proxyStr) {
  const proxy = parseProxy(proxyStr);
  const args = ["--no-sandbox", "--disable-setuid-sandbox"];
  if (proxy) args.push(`--proxy-server=${proxy.hostname}:${proxy.port}`);

  const browser = await puppeteer.launch({ headless: true, args });
  try {
    const page = await browser.newPage();
    if (proxy?.username) {
      await page.authenticate({
        username: decodeURIComponent(proxy.username),
        password: decodeURIComponent(proxy.password),
      });
    }
    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36"
    );
    await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
    await new Promise(r => setTimeout(r, 4000));
    const html = await page.content();
    await page.close();
    await browser.close();
    return html;
  } catch (err) {
    await browser.close();
    throw err;
  }
}

async function scrapeStorePage(store, pageNum) {
  const proxy = nextProxy();
  const pageUrl = `${store.url}&_pgn=${pageNum}`;
  const storeJsonPath = path.join(DATA_DIR, `${store.name}.json`);

  let existing = [];
  if (fs.existsSync(storeJsonPath)) {
    try { existing = JSON.parse(fs.readFileSync(storeJsonPath, "utf8")) || []; } catch {}
  }

  const now = Date.now();
  const byId = new Map(existing.map(x => [x.id, x]));

  logger.info(`[SCRAPE] ${store.name} page ${pageNum} via ${proxy}`);
  const html = await fetchHtmlWithProxy(pageUrl, proxy);
  const newItems = siftHtml(html)
    .map(it => ({ ...it, id: extractItemId(it.url) }))
    .filter(it => it.id && /bid/i.test(it.bids || ""));

  let added = 0;
  for (const it of newItems) {
    const prev = byId.get(it.id);
    if (!prev) added++;
    byId.set(it.id, { ...it, firstSeen: prev?.firstSeen || now, lastSeen: now });
  }

  for (const [id, entry] of byId.entries()) {
    if (parseTimeToSeconds(entry.timeLeft) === 0) {
      byId.delete(id);
    }
  }

  const merged = Array.from(byId.values()).sort(
    (a, b) => parseTimeToSeconds(a.timeLeft) - parseTimeToSeconds(b.timeLeft)
  );

  fs.writeFileSync(storeJsonPath, JSON.stringify(merged, null, 2), "utf8");
  logger.info(`[PAGE SAVED] ${store.name} page ${pageNum}: +${added} new, total ${merged.length}`);

  await new Promise(r => setTimeout(r, 2000 + Math.random() * 4000));
}

async function scrapeAllRoundRobin() {
  for (let pageNum = 1; pageNum <= MAX_PAGES; pageNum++) {
    for (const store of STORES) {
      try {
        await scrapeStorePage(store, pageNum);
      } catch (err) {
        logger.warn(`[FAIL] ${store.name} page ${pageNum}: ${err.message}`);
      }
    }
  }
}

// 🚀 Initial scrape (first 2 pages only)
(async () => {
  for (let p = 1; p <= 2; p++) {
    for (const s of STORES) {
      try {
        await scrapeStorePage(s, p);
      } catch (err) {
        logger.warn(`Startup scrape error on ${s.name} page ${p}: ${err.message}`);
      }
    }
  }
})();

// ⏳ Hot scrape
setInterval(async () => {
  for (let p = 1; p <= 2; p++) {
    for (const s of STORES) {
      try {
        await scrapeStorePage(s, p);
      } catch (err) {
        logger.warn(`Hot scrape error on ${s.name} page ${p}: ${err.message}`);
      }
    }
  }
}, SCRAPE_INTERVAL_MS);

// 🕒 Deep scrape hourly
setInterval(scrapeAllRoundRobin, DEEP_SCRAPE_INTERVAL_MS);

app.get("/items", (req, res) => {
  const combined = [];
  for (const s of STORES) {
    const p = path.join(DATA_DIR, `${s.name}.json`);
    if (fs.existsSync(p)) {
      const arr = JSON.parse(fs.readFileSync(p, "utf8"));
      combined.push(...arr.map(i => ({ ...i, store: s.name })));
    }
  }
  res.json(combined);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => logger.info(`PokePulse running at http://localhost:${PORT}`));
