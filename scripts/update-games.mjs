scripts/update-games.mjs
import fs from "node:fs";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

function pad2(n) { return String(n).padStart(2, "0"); }
function formatVn(ms, withYear = true) {
  const d = new Date(ms + 7 * 3600 * 1000);
  const dm = `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}`;
  const hm = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  return withYear ? `${dm}/${d.getUTCFullYear()} ${hm}` : `${dm} ${hm}`;
}
function normTitle(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function readExisting() {
  try {
    return JSON.parse(fs.readFileSync("games.json", "utf8"));
  } catch {
    return { freeNow: [], upcoming: [], sources: {} };
  }
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, "Accept": "application/json" }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} (${url})`);
  return res.json();
}

async function fetchEpicByCountry(country) {
  const url = `https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=${country}&allowCountries=${country}&_t=${Date.now()}`;
  const json = await fetchJson(url);
  const els = json?.data?.Catalog?.searchStore?.elements;
  if (!Array.isArray(els)) throw new Error("Epic payload invalid");

  const now = Date.now();
  const freeNow = [];
  const upcoming = [];
  const seenFree = new Set();
  const seenUp = new Set();

  for (const el of els) {
    if (!el?.title) continue;
    const offerType = String(el.offerType || "").toUpperCase();
    if (/^(?:ADD_ON|DLC|VIRTUAL_CURRENCY|CONSUMABLE|DEMO|UNLOCKABLE)$/.test(offerType)) continue;

    const title = String(el.title).trim();
    const isMystery = /^\s*mystery\s+game/i.test(title);
    let slug = "";
    if (Array.isArray(el.catalogNs?.mappings)) {
      for (const mp of el.catalogNs.mappings) {
        if (mp?.pageSlug) {
          slug = mp.pageSlug;
          if (mp.pageType === "productHome") break;
        }
      }
    }
    if (!slug && Array.isArray(el.offerMappings)) {
      slug = el.offerMappings.find((m) => m?.pageSlug)?.pageSlug || "";
    }
    if (!slug && el.productSlug) slug = String(el.productSlug).replace(/\/home$/i, "");
    if (!slug && el.urlSlug) slug = String(el.urlSlug);
    slug = String(slug || "").replace(/^\/+|\/+$/g, "");

    const itemUrl = !isMystery && slug && !/^(?:free-games|home|store)$/i.test(slug)
      ? `https://store.epicgames.com/en-US/${offerType === "BUNDLE" ? "bundles/" : "p/"}${slug}`
      : "https://store.epicgames.com/en-US/free-games";

    let image = "";
    if (Array.isArray(el.keyImages)) {
      image = el.keyImages.find((k) => k?.url && /Wide|Thumbnail|OfferImage/i.test(String(k.type || "")))?.url
        || el.keyImages[0]?.url || "";
    }

    const tp = el.price?.totalPrice;
    const discPrice = tp?.discountPrice != null ? Number(tp.discountPrice) : NaN;
    let origFmt = tp?.fmtPrice?.originalPrice ? String(tp.fmtPrice.originalPrice) : "";
    if (/^0(?:\.0+)?$/.test(origFmt.replace(/[^0-9.]/g, ""))) origFmt = "";

    const nk = normTitle(title);

    let matchedNow = null;
    for (const grp of el.promotions?.promotionalOffers || []) {
      for (const o of grp?.promotionalOffers || []) {
        if (Number(o?.discountSetting?.discountPercentage) !== 0) continue;
        const st = Date.parse(o.startDate || "");
        const en = Date.parse(o.endDate || "");
        if (!Number.isNaN(st) && !Number.isNaN(en) && st <= now && en > now && (Number.isNaN(discPrice) || discPrice === 0)) {
          matchedNow = o;
          break;
        }
      }
      if (matchedNow) break;
    }

    if (matchedNow) {
      if (!seenFree.has(nk)) {
        seenFree.add(nk);
        freeNow.push({
          title,
          platform: "epic",
          store: "epic",
          url: itemUrl,
          image,
          originalPrice: origFmt,
          endIso: matchedNow.endDate || "",
          note: origFmt ? `Giảm 100% (Gốc ${origFmt})` : "Giảm 100%"
        });
      }
      continue;
    }

    let matchedUp = null;
    for (const grp of el.promotions?.upcomingPromotionalOffers || []) {
      for (const uo of grp?.promotionalOffers || []) {
        if (Number(uo?.discountSetting?.discountPercentage) !== 0) continue;
        const ust = Date.parse(uo.startDate || "");
        if (!Number.isNaN(ust) && ust > now) {
          matchedUp = uo;
          break;
        }
      }
      if (matchedUp) break;
    }

    if (matchedUp && !seenFree.has(nk)) {
      const uk = `${nk}|${matchedUp.startDate || ""}`;
      if (!seenUp.has(uk)) {
        seenUp.add(uk);
        upcoming.push({
          title,
          platform: "epic",
          store: "epic",
          url: itemUrl,
          image,
          originalPrice: origFmt,
          startIso: matchedUp.startDate || "",
          endIso: matchedUp.endDate || "",
          note: `Mở miễn phí: ${formatVn(Date.parse(matchedUp.startDate), false)}`
        });
      }
    }
  }

  upcoming.sort((a, b) => (Date.parse(a.startIso || "") || 0) - (Date.parse(b.startIso || "") || 0));
  return { ok: true, country, freeNow, upcoming };
}

async function fetchEpic() {
  const vn = await fetchEpicByCountry("VN");
  if (vn.freeNow.length > 0) return vn;
  try {
    const us = await fetchEpicByCountry("US");
    if (us.freeNow.length > 0) return us;
  } catch (e) {
    console.warn("Epic US fallback failed:", e.message);
  }
  return vn;
}

async function fetchSteam() {
  const url = `https://store.steampowered.com/search/results/?query&maxprice=free&specials=1&category1=998&cc=vn&l=english&json=1&_t=${Date.now()}`;
  const json = await fetchJson(url);
  if (!Array.isArray(json?.items)) throw new Error("Steam payload invalid");
  const freeNow = [];
  const seen = new Set();
  for (const it of json.items) {
    if (!it?.name) continue;
    const title = String(it.name).trim();
    const nk = normTitle(title);
    if (!nk || seen.has(nk)) continue;
    seen.add(nk);
    const logo = String(it.logo || "");
    const m = logo.match(/\/apps\/(\d+)\//i);
    const itemUrl = m
      ? `https://store.steampowered.com/app/${m[1]}/`
      : `https://store.steampowered.com/search/?term=${encodeURIComponent(title)}`;
    freeNow.push({
      title,
      platform: "steam",
      store: "steam",
      url: itemUrl,
      image: logo,
      originalPrice: "",
      endIso: "",
      note: "Giảm 100%"
    });
  }
  return { ok: true, country: "VN", freeNow };
}

const prev = readExisting();
const [epicRes, steamRes] = await Promise.allSettled([fetchEpic(), fetchSteam()]);

let epicFree = [];
let upcoming = [];
let epicSrc = "giu_cu";
let epicOk = false;
if (epicRes.status === "fulfilled") {
  epicFree = epicRes.value.freeNow;
  upcoming = epicRes.value.upcoming;
  epicSrc = epicRes.value.country;
  epicOk = true;
} else {
  console.error("Epic error:", epicRes.reason?.message || epicRes.reason);
  epicFree = (prev.freeNow || []).filter((g) => g.platform === "epic");
  upcoming = prev.upcoming || [];
}

let steamFree = [];
let steamSrc = "giu_cu";
let steamOk = false;
if (steamRes.status === "fulfilled") {
  steamFree = steamRes.value.freeNow;
  steamSrc = steamRes.value.country;
  steamOk = true;
} else {
  console.error("Steam error:", steamRes.reason?.message || steamRes.reason);
  steamFree = (prev.freeNow || []).filter((g) => g.platform === "steam");
}

if (!epicOk && !steamOk) {
  console.error("Ca Epic va Steam deu loi, giu nguyen file cu.");
  process.exit(1);
}

const nowMs = Date.now();
const output = {
  generatedTs: nowMs,
  updatedAt: `${formatVn(nowMs, true)} (GitHub)`,
  freeNow: [...epicFree, ...steamFree],
  upcoming,
  errors: [],
  sources: { epic: epicSrc, steam: steamSrc }
};

fs.writeFileSync("games.json", JSON.stringify(output, null, 2), "utf8");
fs.writeFileSync("data.json", JSON.stringify(output, null, 2), "utf8");
fs.writeFileSync("data.js", `window.APP_DATA = ${JSON.stringify(output)};\n`, "utf8");
console.log(`OK: ${output.freeNow.length} free, ${upcoming.length} upcoming (Epic=${epicSrc}, Steam=${steamSrc})`);
