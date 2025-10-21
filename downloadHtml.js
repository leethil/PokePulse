import fs from "fs";
import puppeteer from "puppeteer";

const proxies = fs
  .readFileSync("proxies.txt", "utf8")
  .split("\n")
  .map(p => p.trim())
  .filter(Boolean);

const urls = [
  {
    name: "psa",
    link: "https://www.ebay.com/sch/i.html?_dkr=1&iconV2Request=true&_blrs=recall_filtering&_ssn=psa&store_name=psa&_sop=1&_oac=1&LH_Auction=1",
  },
  {
    name: "probstein123",
    link: "https://www.ebay.com/sch/i.html?_dkr=1&iconV2Request=true&_blrs=recall_filtering&_ssn=probstein123&store_cat=0&store_name=probstein123&_sop=1&_oac=1&LH_Auction=1",
  },
  {
    name: "zandgemporium",
    link: "https://www.ebay.com/sch/i.html?_dkr=1&iconV2Request=true&_blrs=recall_filtering&_ssn=zandgemporium&store_name=zandgemporium&_sop=1&_oac=1&LH_Auction=1",
  },
];

async function fetchHtml(url, proxy, fileName) {
  console.log(`[FETCH] Launching browser via ${proxy}`);
  const [protocol, proxyCredHost] = proxy.split("://");
  const [credentials, hostPort] = proxyCredHost.split("@");
  const [username, password] = credentials.split(":");

  const browser = await puppeteer.launch({
    headless: true,
    args: [
      `--proxy-server=${protocol}://${hostPort}`,
      "--no-sandbox",
      "--disable-setuid-sandbox",
    ],
  });

  const page = await browser.newPage();
  await page.authenticate({ username, password });

  try {
    console.log(`[NAVIGATE] ${url}`);
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
    await new Promise(r => setTimeout(r, 5000));

    const html = await page.content();
    fs.writeFileSync(fileName, html);
    console.log(`[SAVED] ${fileName}`);
  } catch (err) {
    console.error(`[ERROR] ${url}: ${err.message}`);
  }

  await browser.close();
}


(async () => {
  for (let i = 0; i < urls.length; i++) {
    const proxy = proxies[i % proxies.length];
    const { name, link } = urls[i];
    const fileName = `${name}.html`;
    await fetchHtml(link, proxy, fileName);
  }
  console.log("✅ Done! HTML files saved in your PokePulse folder.");
})();
