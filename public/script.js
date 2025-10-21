let allListings = [];
let currentPage = 1;
let pageSize = 25; // default rows per page

function parseTimeToSeconds(str) {
  if (!str || typeof str !== "string") return Number.MAX_SAFE_INTEGER;
  const s = str.toLowerCase();
  if (s.includes("ended")) return Number.MAX_SAFE_INTEGER;
  const d = /(\d+)\s*d/.exec(s)?.[1] ?? 0;
  const h = /(\d+)\s*h/.exec(s)?.[1] ?? 0;
  const m = /(\d+)\s*m/.exec(s)?.[1] ?? 0;
  const sec = /(\d+)\s*s/.exec(s)?.[1] ?? 0;
  return (parseInt(d) || 0) * 86400 + (parseInt(h) || 0) * 3600 + (parseInt(m) || 0) * 60 + (parseInt(sec) || 0) || Number.MAX_SAFE_INTEGER;
}

async function loadData() {
  try {
    const res = await fetch("/items");
    const data = await res.json();
    allListings = Array.isArray(data) ? data : [];
    // Normalize/ensure timeLeftSeconds exists
    for (const it of allListings) {
      if (!Number.isFinite(it.timeLeftSeconds)) {
        it.timeLeftSeconds = parseTimeToSeconds(it.timeLeft);
      }
    }
    // Sort once globally (server already does it, this is a safety net)
    allListings.sort((a, b) => (a.timeLeftSeconds ?? Number.MAX_SAFE_INTEGER) - (b.timeLeftSeconds ?? Number.MAX_SAFE_INTEGER));
    currentPage = 1;
    // apply default filters if first load
    const pf = document.getElementById("pokemonFilter");
    if (pf && !pf.dataset._initialized) {
      pf.value = "psaPokemon";
      pf.dataset._initialized = "1";
    }
    const ps = document.getElementById("pageSize");
    if (ps && !ps.dataset._initialized) {
      ps.value = "25";
      pageSize = 25;
      ps.dataset._initialized = "1";
    }
    renderListings();
  } catch (err) {
    console.error("Failed to load data:", err);
  }
}

function renderListings() {
  const searchTerm = (document.getElementById("searchBox")?.value || "").toLowerCase();
  const storeFilter = document.getElementById("storeSelect")?.value || "";
  const pokemonFilter = document.getElementById("pokemonFilter")?.value || "all";
  pageSize = parseInt(document.getElementById("pageSize")?.value || pageSize, 10);

  let filtered = allListings.filter((item) => {
    if (searchTerm && !item.title.toLowerCase().includes(searchTerm)) return false;
    if (storeFilter && item.store !== storeFilter) return false;

    const titleLower = item.title.toLowerCase();
    const isPokemon = titleLower.includes("pokemon") || titleLower.includes("pokémon");
    const isPSAinTitle = titleLower.includes("psa");

    switch (pokemonFilter) {
      case "pokemon":
        return isPokemon;
      case "psaPokemon":
        return isPokemon && isPSAinTitle; // both must be in title
      case "psaAll":
        return isPSAinTitle; // only requires "psa" in title
      case "all":
      default:
        return true;
    }
  });

  // Rely on precomputed numeric field to sort (global)
  // 🧩 Sort based on selected option
const sortSelect = document.getElementById("sortSelect");
const sortMode = sortSelect ? sortSelect.value : "endingSoonest";

filtered.sort((a, b) => {
  const tA = a.timeLeftSeconds ?? Number.MAX_SAFE_INTEGER;
  const tB = b.timeLeftSeconds ?? Number.MAX_SAFE_INTEGER;
  const bidsA = parseInt(a.bids) || 0;
  const bidsB = parseInt(b.bids) || 0;
  const priceA = parseFloat((a.price || "").replace(/[^0-9.]/g, "")) || 0;
  const priceB = parseFloat((b.price || "").replace(/[^0-9.]/g, "")) || 0;

  switch (sortMode) {
    case "mostBids":
      return bidsB - bidsA; // highest bids first
    case "highestPrice":
      return priceB - priceA; // highest price first
    case "endingSoonest":
    default:
      return tA - tB; // ending soonest first
  }
});


  // pagination
  const totalPages = Math.ceil(filtered.length / pageSize) || 1;
  currentPage = Math.min(Math.max(1, currentPage), totalPages);

  const start = (currentPage - 1) * pageSize;
  const end = start + pageSize;
  const pageItems = filtered.slice(start, end);

  // render cards
  const listings = document.getElementById("listings");
  listings.innerHTML = "";
  for (const item of pageItems) {
    const card = document.createElement("a");
    card.href = item.url;
    card.className = "card";
    card.target = "_blank";

    const img = document.createElement("img");
    img.src = item.image;
    img.alt = item.title;

    const meta = document.createElement("div");
    meta.className = "meta";

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = item.title;

    const price = document.createElement("div");
    price.className = "price";
    price.textContent = item.price;

    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = `${item.bids || "0 bids"} • ${item.timeLeft || "?"}`;

    meta.appendChild(title);
    meta.appendChild(price);
    meta.appendChild(sub);
    card.appendChild(img);
    card.appendChild(meta);
    listings.appendChild(card);
  }

  renderPagination(totalPages);
}

function renderPagination(totalPages) {
  const pagination = document.getElementById("pagination");
  if (!pagination) return;
  pagination.innerHTML = "";

  const makeBtn = (text, page, active = false) => {
    const btn = document.createElement("button");
    btn.textContent = text;
    if (active) btn.classList.add("active");
    btn.addEventListener("click", () => {
      currentPage = page;
      renderListings();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    return btn;
  };

  // Prev
  if (currentPage > 1) pagination.appendChild(makeBtn("⟨", currentPage - 1));

  // Always 1
  pagination.appendChild(makeBtn("1", 1, currentPage === 1));

  const total = totalPages;
  const start = Math.max(2, currentPage - 2);
  const end = Math.min(total - 1, currentPage + 2);

  if (start > 2) {
    const span = document.createElement("span");
    span.textContent = "...";
    pagination.appendChild(span);
  }

  for (let i = start; i <= end; i++) {
    pagination.appendChild(makeBtn(String(i), i, i === currentPage));
  }

  if (end < total - 1) {
    const span = document.createElement("span");
    span.textContent = "...";
    pagination.appendChild(span);
  }

  if (total > 1) {
    pagination.appendChild(makeBtn(String(total), total, currentPage === total));
  }

  if (total > 6) {
    const input = document.createElement("input");
    input.type = "number";
    input.placeholder = "Page";
    input.min = 1;
    input.max = total;
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const val = parseInt(input.value, 10);
        if (val >= 1 && val <= total) {
          currentPage = val;
          renderListings();
          window.scrollTo({ top: 0, behavior: "instant" });
        }
      }
    });
    pagination.appendChild(input);
  }

  // Next
  if (currentPage < totalPages) pagination.appendChild(makeBtn("⟩", currentPage + 1));
}

/* Controls that already exist in your HTML:
   - #searchBox
   - #storeSelect
   - #pokemonFilter  (values: all, pokemon, psaPokemon, psaAll)
   - #pageSize       (values: 5,10,25,50,75,100)
*/

window.addEventListener("DOMContentLoaded", () => {
  // defaults
  const pf = document.getElementById("pokemonFilter");
  if (pf) pf.value = "psaPokemon";

  const ps = document.getElementById("pageSize");
  if (ps) {
    ps.value = "25";
    pageSize = 25;
  }

  // listeners
  document.getElementById("searchBox")?.addEventListener("input", () => {
    currentPage = 1;
    renderListings();
  });
  document.getElementById("storeSelect")?.addEventListener("change", () => {
    currentPage = 1;
    renderListings();
  });
  document.getElementById("pokemonFilter")?.addEventListener("change", () => {
    currentPage = 1;
    renderListings();
  });
  document.getElementById("pageSize")?.addEventListener("change", (e) => {
    pageSize = parseInt(e.target.value, 10);
    currentPage = 1;
    renderListings();
  });

  // 🧩 Sort selector listener
document.getElementById("sortSelect")?.addEventListener("change", () => {
  currentPage = 1;
  renderListings();
});


  renderListings();
});

loadData();
setInterval(loadData, 60000);
