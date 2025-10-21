// ---------- State ----------
const state = {
  all: [],
  page: 1,
  pageSize: 25,            // default page size
  search: "",
  store: "",               // "", "psa", "probstein123", "zandgemporium"
  pokemonFilter: "psaPokemon" // "all" | "pokemon" | "psaPokemon" | "psaAll"
};

// ---------- Utilities ----------
function parseTimeToSeconds(str) {
  if (!str || typeof str !== "string") return Number.MAX_SAFE_INTEGER;

  // Quick outs for funky values
  const low = str.toLowerCase();
  if (low.includes("ended")) return 0;
  if (low.includes("just now")) return 1;

  let h = 0, m = 0, s = 0;
  const hMatch = str.match(/(\d+)\s*h/i);
  const mMatch = str.match(/(\d+)\s*m/i);
  const sMatch = str.match(/(\d+)\s*s/i);
  if (hMatch) h = parseInt(hMatch[1], 10);
  if (mMatch) m = parseInt(mMatch[1], 10);
  if (sMatch) s = parseInt(sMatch[1], 10);

  const tot = h * 3600 + m * 60 + s;
  return tot > 0 ? tot : Number.MAX_SAFE_INTEGER;
}

function ensureControlsExist() {
  const controls = document.querySelector(".controls");
  if (!controls) return;

  // Pokémon filter select
  if (!document.getElementById("pokemonFilter")) {
    const sel = document.createElement("select");
    sel.id = "pokemonFilter";
    sel.innerHTML = `
      <option value="psaPokemon">Show only PSA Pokémon</option>
      <option value="pokemon">Show only Pokémon</option>
      <option value="psaAll">Show all PSA</option>
      <option value="all">Show all auctions</option>
    `;
    controls.appendChild(sel);
  }

  // Page size select
  if (!document.getElementById("pageSize")) {
    const sel = document.createElement("select");
    sel.id = "pageSize";
    [5,10,25,50,75,100].forEach(n => {
      const opt = document.createElement("option");
      opt.value = String(n);
      opt.textContent = `${n} per page`;
      sel.appendChild(opt);
    });
    controls.appendChild(sel);
  }
}

// ---------- Data pipeline ----------
function getFilteredSorted() {
  const search = state.search.toLowerCase();
  const store = state.store;

  let out = state.all.filter(item => {
    if (search && !item.title?.toLowerCase().includes(search)) return false;
    if (store && item.store !== store) return false;

    const titleLower = (item.title || "").toLowerCase();
    const isPokemon = titleLower.includes("pokemon") || titleLower.includes("pokémon");
    const isPSAinTitle = titleLower.includes("psa");

    switch (state.pokemonFilter) {
      case "pokemon":
        return isPokemon;
      case "psaPokemon":
        return isPokemon && isPSAinTitle;      // PSA + Pokémon in TITLE
      case "psaAll":
        return isPSAinTitle;                   // any PSA in title
      case "all":
      default:
        return true;
    }
  });

  // ✅ GLOBAL sort (ending soonest first) BEFORE paginating
  out.sort((a, b) => parseTimeToSeconds(a.timeLeft) - parseTimeToSeconds(b.timeLeft));

  return out;
}

function paginate(list) {
  const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * state.pageSize;
  const end = start + state.pageSize;
  return { totalPages, pageItems: list.slice(start, end) };
}

// ---------- Rendering ----------
function render() {
  const list = getFilteredSorted();
  const { totalPages, pageItems } = paginate(list);

  // Cards
  const root = document.getElementById("listings");
  root.innerHTML = "";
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
    title.textContent = item.title || "";

    const price = document.createElement("div");
    price.className = "price";
    price.textContent = item.price || "";

    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = `${item.bids || "0 bids"} • ${item.timeLeft || "?"}`;

    meta.appendChild(title);
    meta.appendChild(price);
    meta.appendChild(sub);
    card.appendChild(img);
    card.appendChild(meta);
    root.appendChild(card);
  }

  renderPagination(totalPages);
}

function renderPagination(totalPages) {
  const container = document.getElementById("pagination");
  container.innerHTML = "";

  const makeBtn = (txt, page, active = false) => {
    const b = document.createElement("button");
    b.textContent = String(txt);
    if (active) b.classList.add("active");
    b.addEventListener("click", () => {
      state.page = page;
      render();
    });
    return b;
  };

  const maxAround = 2;

  if (state.page > 1) container.appendChild(makeBtn("⟨", state.page - 1));

  // Always show 1
  container.appendChild(makeBtn(1, 1, state.page === 1));

  let start = Math.max(2, state.page - maxAround);
  let end = Math.min(totalPages - 1, state.page + maxAround);

  if (start > 2) {
    const span = document.createElement("span");
    span.textContent = "...";
    container.appendChild(span);
  }

  for (let i = start; i <= end; i++) {
    container.appendChild(makeBtn(i, i, i === state.page));
  }

  if (end < totalPages - 1) {
    const span = document.createElement("span");
    span.textContent = "...";
    container.appendChild(span);
  }

  if (totalPages > 1) {
    container.appendChild(makeBtn(totalPages, totalPages, state.page === totalPages));
  }

  if (state.page < totalPages) container.appendChild(makeBtn("⟩", state.page + 1));

  // Jump-to-page
  if (totalPages > 6) {
    const input = document.createElement("input");
    input.type = "number";
    input.placeholder = "Page";
    input.min = 1;
    input.max = totalPages;
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const v = parseInt(input.value, 10);
        if (v >= 1 && v <= totalPages) {
          state.page = v;
          render();
        }
      }
    });
    container.appendChild(input);
  }
}

// ---------- Events ----------
function attachEvents() {
  const searchEl = document.getElementById("searchBox");
  if (searchEl) {
    searchEl.addEventListener("input", () => {
      state.search = searchEl.value || "";
      state.page = 1;
      render();
    });
  }

  const storeEl = document.getElementById("storeSelect");
  if (storeEl) {
    storeEl.addEventListener("change", () => {
      state.store = storeEl.value || "";
      state.page = 1;
      render();
    });
  }

  const pokemonEl = document.getElementById("pokemonFilter");
  if (pokemonEl) {
    // sync default
    pokemonEl.value = state.pokemonFilter;
    pokemonEl.addEventListener("change", () => {
      state.pokemonFilter = pokemonEl.value;
      state.page = 1;        // always go back to soonest page
      render();
    });
  }

  const pageSizeEl = document.getElementById("pageSize");
  if (pageSizeEl) {
    // sync default
    pageSizeEl.value = String(state.pageSize);
    pageSizeEl.addEventListener("change", () => {
      state.pageSize = parseInt(pageSizeEl.value, 10) || 25;
      state.page = 1;        // always go back to page 1 on size change
      render();
    });
  }
}

// ---------- Data load ----------
async function loadData() {
  try {
    const res = await fetch("/items");
    const data = await res.json();
    state.all = Array.isArray(data) ? data : [];
    // Always reset to page 1 on new data so earliest is shown first
    state.page = 1;
    render();
  } catch (e) {
    console.error("Failed to load data:", e);
  }
}

// ---------- Init ----------
window.addEventListener("DOMContentLoaded", () => {
  // Make sure controls we rely on exist
  ensureControlsExist();

  // Attach listeners AFTER controls are present
  attachEvents();

  // Render empty state quickly, then load
  render();
  loadData();

  // Refresh data periodically (keeps order correct)
  setInterval(loadData, 60_000);
});
