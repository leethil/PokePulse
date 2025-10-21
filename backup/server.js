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
    url:
      "https://www.ebay.com/sch/i.html?_dkr=1&iconV2Request=true&_blrs=recall_filtering&_ssn=psa&store_name=psa&_sop=1&_oac=1&LH_Auction=1&_ipg=240",
  },
  {
    name: "probstein123",
    url:
      "https://www.ebay.com/sch/i.html?_dkr=1&iconV2Request=true&_blrs=recall_filtering&_ssn=probstein123&store_cat=0&store_name=probstein123&_sop=1&_oac=1&LH_Auction=1&_ipg=240",
  },
  {
    name: "zandgemporium",
    url:
      "https://www.ebay.com/sch/i.html?_dkr=1&iconV2Request=true&_blrs=recall_filtering&_ssn=zandgemporium&store_name=zandgemporium&_sop=1&_oac=1&LH_Auction=1&_ipg=240",
  },
];

const DATA_DIR = path.join(__dirname, "public", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

const SCRAPE_INTERVAL_MS = 480000; // every 8 minutes
const START_DELAY_MS = 60 * 60 * 1000; // 1 hour before first full scrape

const PROXY_FILE = path.join(__dirname, "proxies.txt");
let PROXIES = fs.existsSync(PROXY_FILE)
  ? fs
      .readFileSync(PROXY_FILE, "utf8")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  : [];
logger.info(`Loaded ${PROXIES.length} proxies from proxies.txt`);
let proxyIndex = 0;
const nextProxy = () =>
  PROXIES.length ? PROXIES[(proxyIndex++) % PROXIES.length] : null;

function parseProxy(urlStr) {
  if (!urlStr) return null;
  try {
    return new URL(urlStr.includes("://") ? urlStr : "http://" + urlStr);
  } catch {
    return null;
  }
}

function parseTimeToSeconds(str) {
  if (!str || typeof str !== "string") return Number.MAX_SAFE_INTEGER;
  const s = str.toLowerCase();
  if (s.includes("ended")) return Number.MAX_SAFE_INTEGER;
  const d = /(\d+)\s*d/.exec(s)?.[1] ?? 0;
  const h = /(\d+)\s*h/.exec(s)?.[1] ?? 0;
  const m = /(\d+)\s*m/.exec(s)?.[1] ?? 0;
  const sec = /(\d+)\s*s/.exec(s)?.[1] ?? 0;
  return (
    (parseInt(d) || 0) * 86400 +
      (parseInt(h) || 0) * 3600 +
      (parseInt(m) || 0) * 60 +
      (parseInt(sec) || 0) ||
    Number.MAX_SAFE_INTEGER
  );
}

function extractItemId(url) {
  const m = (url || "").match(/\/itm\/(\d+)/i);
  return m ? m[1] : null;
}

/* ---------- Merge all store JSONs into one sorted list ---------- */
function writeMergedAllJson() {
  const merged = [];
  for (const s of STORES) {
    const fp = path.join(DATA_DIR, `${s.name}.json`);
    if (!fs.existsSync(fp)) continue;
    try {
      const arr = JSON.parse(fs.readFileSync(fp, "utf8")) || [];
      for (const it of arr) {
        const tls = Number.isFinite(it.timeLeftSeconds)
          ? it.timeLeftSeconds
          : parseTimeToSeconds(it.timeLeft);
        merged.push({ ...it, timeLeftSeconds: tls });
      }
    } catch (e) {
      logger.warn(`Failed reading ${s.name}.json: ${e.message}`);
    }
  }

  merged.sort((a, b) => {
    const ta = a.timeLeftSeconds ?? Number.MAX_SAFE_INTEGER;
    const tb = b.timeLeftSeconds ?? Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    if ((a.lastSeen || 0) !== (b.lastSeen || 0))
      return (a.lastSeen || 0) - (b.lastSeen || 0);
    return String(a.id || "").localeCompare(String(b.id || ""));
  });

  fs.writeFileSync(
    path.join(DATA_DIR, "all.json"),
    JSON.stringify(merged, null, 2),
    "utf8"
  );
  logger.info(`[ALL] wrote ${merged.length} globally sorted items to data/all.json`);
}

/* ---------- Puppeteer Fetch ---------- */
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
    await new Promise((r) => setTimeout(r, 4000));
    const html = await page.content();
    await browser.close();
    return html;
  } catch (err) {
    await browser.close();
    throw err;
  }
}

/* ---------- Scraper per Store ---------- */
async function scrapeStore(store) {
  const proxy = nextProxy();
  const now = Date.now();
  const storeJsonPath = path.join(DATA_DIR, `${store.name}.json`);
  let existing = [];
  if (fs.existsSync(storeJsonPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(storeJsonPath, "utf8")) || [];
    } catch {}
  }
  const byId = new Map(existing.map((x) => [x.id, x]));
  let pageNum = 1;
  const MAX_PAGES = 50;

  try {
    while (pageNum <= MAX_PAGES) {
      const pageUrl = `${store.url}&_pgn=${pageNum}`;
      logger.info(`[SCRAPE] ${store.name} page ${pageNum} via ${proxy || "no-proxy"}`);

      let html;
      try {
        html = await fetchHtmlWithProxy(pageUrl, proxy);
      } catch (e) {
        logger.warn(`[WARN] ${store.name} page ${pageNum} failed: ${e.message}`);
        break;
      }

      const newItems = siftHtml(html)
        .map((it) => ({ ...it, id: extractItemId(it.url) }))
        .filter((it) => it.id && /bid/i.test(it.bids || ""));
      if (!newItems.length) break;

      let added = 0;
      for (const it of newItems) {
        const prev = byId.get(it.id);
        const tls = parseTimeToSeconds(it.timeLeft);
        if (!prev) added++;
        byId.set(it.id, {
          ...it,
          timeLeftSeconds: tls,
          firstSeen: prev?.firstSeen || now,
          lastSeen: now,
        });
      }

      const arr = Array.from(byId.values()).sort(
        (a, b) =>
          (a.timeLeftSeconds ?? Number.MAX_SAFE_INTEGER) -
          (b.timeLeftSeconds ?? Number.MAX_SAFE_INTEGER)
      );
      fs.writeFileSync(storeJsonPath, JSON.stringify(arr, null, 2), "utf8");
      logger.info(`[PAGE SAVED] ${store.name} page ${pageNum}: +${added} new, total ${arr.length}`);
      writeMergedAllJson();
      if (byId.size >= 3333) break;
      pageNum++;
    }
    logger.info(`✅ ${store.name}: ${byId.size} active auctions saved`);
  } catch (err) {
    logger.warn(`Error on ${store.name}: ${err.message}`);
  }
}

/* ---------- Full Scan ---------- */
async function scrapeAll() {
  logger.info("🕒 Starting full scrape across all stores...");
  for (const s of STORES) {
    await scrapeStore(s);
  }
  writeMergedAllJson();
  logger.info("✅ Full scrape completed.");
}

/* ---------- API ---------- */
app.get("/items", (req, res) => {
  const file = path.join(DATA_DIR, "all.json");
  if (fs.existsSync(file)) {
    try {
      const arr = JSON.parse(fs.readFileSync(file, "utf8")) || [];
      return res.json(arr);
    } catch (e) {
      logger.warn(`[API] all.json read error: ${e.message}`);
    }
  }
  writeMergedAllJson();
  const arr = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : [];
  res.json(arr);
});

/* ---------- Startup ---------- */
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => logger.info(`PokePulse running at http://localhost:${PORT}`));

/* ---------- Schedule ---------- */

// wait 1 hour before first full scrape
logger.info("⏳ Waiting 1 hour before first full scrape...");
setTimeout(() => {
  scrapeAll();
  setInterval(scrapeAll, SCRAPE_INTERVAL_MS);
}, START_DELAY_MS);
