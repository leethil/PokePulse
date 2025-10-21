import * as cheerio from "cheerio";
import fs from "fs";

/**
 * Extracts active auction listings from eBay HTML (new s-card layout).
 * @param {string} htmlOrPath - HTML string or .html file path
 * @returns {Array} listings
 */
export function siftHtml(htmlOrPath) {
  const html = htmlOrPath.endsWith(".html")
    ? fs.readFileSync(htmlOrPath, "utf8")
    : htmlOrPath;

  const $ = cheerio.load(html);
  const listings = [];

  $("li.s-card").each((i, el) => {
    const title = $(el)
      .find(".s-card__title .su-styled-text")
      .first()
      .text()
      .trim();

    const price = $(el)
      .find(".s-card__price")
      .first()
      .text()
      .trim();

    const bids = $(el)
      .find(".su-styled-text.secondary.large")
      .filter((_, e) => $(e).text().includes("bid"))
      .first()
      .text()
      .trim();

    const timeLeft = $(el)
      .find(".s-item__time-left")
      .first()
      .text()
      .trim();

    const url = $(el)
      .find("a.su-link")
      .first()
      .attr("href");

    const image = $(el)
      .find("img.s-card__image")
      .attr("src");

    // Only include active auctions (those with bids or "Time left")
    const isAuction =
      (bids && bids.length > 0) || /time left/i.test($(el).text());

    if (!title || !url || !isAuction) return;

    listings.push({
      title,
      price,
      bids,
      timeLeft,
      url,
      image,
    });
  });

  // Remove duplicates by URL
  const unique = [];
  const seen = new Set();
  for (const item of listings) {
    if (!seen.has(item.url)) {
      seen.add(item.url);
      unique.push(item);
    }
  }

  return unique;
}
