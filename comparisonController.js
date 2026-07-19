const SavedComparison = require("../models/SavedComparison");

const PLATFORM_NAMES = ["Amazon", "Flipkart", "Myntra", "Reliance Digital"];

const SCRAPE_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "accept-language": "en-US,en;q=0.9",
};

const SCRAPE_DEBUG = process.env.SCRAPE_DEBUG === "true";
const SEARCH_TIMEOUT_MS = Number(process.env.SCRAPE_SEARCH_TIMEOUT_MS || 4500);
const DETAIL_TIMEOUT_MS = Number(process.env.SCRAPE_DETAIL_TIMEOUT_MS || 3000);

const PLATFORM_FEE_CONFIG = {
  Amazon: { shippingPct: 0.012, platformPct: 0.005, paymentPct: 0.0025, handlingFlat: 39 },
  Flipkart: { shippingPct: 0.014, platformPct: 0.006, paymentPct: 0.0028, handlingFlat: 49 },
  Myntra: { shippingPct: 0.018, platformPct: 0.007, paymentPct: 0.0025, handlingFlat: 55 },
  "Reliance Digital": { shippingPct: 0.012, platformPct: 0.005, paymentPct: 0.0025, handlingFlat: 45 },
};

const round2 = (value) => Math.round(value * 100) / 100;

const stableHash = (text) => {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash;
};

const generatePriceHistory = (platformName, productName, currentTotal) => {
  const seed = stableHash(`${platformName}|${productName}`);
  const points = [];
  const now = Date.now();
  const days = 90;

  for (let i = 0; i < 12; i += 1) {
    const t = i / 11;
    const sinusoidal = Math.sin((t * Math.PI * 2) + ((seed % 360) * Math.PI) / 180) * 0.035;
    const drift = ((seed % 17) - 8) * 0.0007 * (i - 6);
    const noise = (((seed >> (i % 8)) % 21) - 10) * 0.0018;
    const factor = 1 + sinusoidal + drift + noise;
    const total = round2(Math.max(currentTotal * 0.82, currentTotal * factor));
    const at = new Date(now - (days - Math.round(t * days)) * 24 * 60 * 60 * 1000).toISOString();
    points.push({ at, total });
  }

  return points;
};

const buildBuyTiming = (currentTotal, history) => {
  if (!history.length) {
    return { recommendation: "Hold", low90d: currentTotal, high90d: currentTotal, changeVsLowPct: 0 };
  }

  const totals = history.map((entry) => entry.total);
  const low90d = Math.min(...totals);
  const high90d = Math.max(...totals);
  const changeVsLowPct = low90d > 0 ? round2(((currentTotal - low90d) / low90d) * 100) : 0;

  let recommendation = "Hold";
  if (changeVsLowPct <= 4) {
    recommendation = "Good time to buy";
  } else if (changeVsLowPct >= 12) {
    recommendation = "Wait for drop";
  }

  return { recommendation, low90d, high90d, changeVsLowPct };
};

const computeFeeBreakdown = (platformName, basePrice) => {
  const cfg = PLATFORM_FEE_CONFIG[platformName] || PLATFORM_FEE_CONFIG.Flipkart;
  const shipping = round2(Math.max(39, basePrice * cfg.shippingPct));
  const platformFee = round2(basePrice * cfg.platformPct);
  const paymentFee = round2(basePrice * cfg.paymentPct);
  const handlingFee = round2(cfg.handlingFlat);
  const hiddenCharges = round2(platformFee + paymentFee + handlingFee);
  const tax = round2((basePrice + shipping + hiddenCharges) * 0.03);
  const total = round2(basePrice + shipping + hiddenCharges + tax);

  return {
    shipping,
    tax,
    hiddenCharges,
    hiddenFeeBreakdown: {
      platformFee,
      paymentFee,
      handlingFee,
    },
    total,
  };
};

const toNumber = (value) => {
  if (value === undefined || value === null) {
    return null;
  }
  const parsed = Number(String(value).replace(/[^\d.]/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const normalizeSpaces = (text) =>
  String(text || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const debugPricing = (platformName, message) => {
  if (!SCRAPE_DEBUG) {
    return;
  }
  console.log(`[Pricing][Debug][${platformName}] ${message}`);
};

const RUPEE_PATTERN = "(?:₹|\\u20b9|â‚¹)";

const normalizePlatformProductUrl = (url, platformName) => {
  if (!url || typeof url !== "string") {
    return null;
  }

  if (/^https?:\/\//i.test(url)) {
    return url;
  }

  if (platformName === "Myntra") {
    return `https://www.myntra.com/${url.replace(/^\/+/, "")}`;
  }

  if (platformName === "Reliance Digital") {
    return `https://www.reliancedigital.in${url.startsWith("/") ? "" : "/"}${url}`;
  }

  return null;
};

const fetchHtmlWithTimeout = async (url, timeoutMs = DETAIL_TIMEOUT_MS) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: SCRAPE_HEADERS,
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    return await response.text();
  } catch (_error) {
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

const buildQueryTokens = (productName) =>
  productName
    .toLowerCase()
    .replace(/([a-z])([0-9])/gi, "$1 $2")
    .replace(/([0-9])([a-z])/gi, "$1 $2")
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);

const ELECTRONICS_KEYWORDS = new Set([
  "laptop",
  "mobile",
  "phone",
  "smartphone",
  "iphone",
  "android",
  "headphone",
  "headphones",
  "earbuds",
  "earphone",
  "earphones",
  "speaker",
  "speakers",
  "smart",
  "watch",
  "tv",
  "television",
  "refrigerator",
  "fridge",
  "washing",
  "machine",
  "mixer",
  "grinder",
  "air",
  "fryer",
  "camera",
  "tablet",
  "monitor",
  "keyboard",
  "mouse",
  "charger",
  "adapter",
  "router",
  "ssd",
  "hdd",
  "console",
  "ac",
  "cooler",
]);

const isElectronicsQuery = (productName, queryTokens) => {
  const normalized = String(productName || "").toLowerCase();
  if (/\b(\d{2,}\s?(gb|tb|hz|inch|inches|mah|mp|w|watts?))\b/i.test(normalized)) {
    return true;
  }
  return queryTokens.some((token) => ELECTRONICS_KEYWORDS.has(token));
};

const titleMatchesQuery = (title, queryTokens) => {
  const hay = String(title || "").toLowerCase();
  const hayCompact = hay.replace(/[^a-z0-9]/g, "");
  if (!queryTokens.length) {
    return true;
  }
  const matched = queryTokens.filter((token) => {
    const compactToken = token.replace(/[^a-z0-9]/g, "");
    return hay.includes(token) || (compactToken && hayCompact.includes(compactToken));
  }).length;
  return matched >= Math.max(1, Math.ceil(queryTokens.length / 2));
};

const likelyHasListingContent = (html, queryTokens, platformName) => {
  const body = String(html || "").toLowerCase();
  const compactBody = body.replace(/[^a-z0-9]/g, "");
  const tokenHits = queryTokens.filter((token) => {
    const compactToken = token.replace(/[^a-z0-9]/g, "");
    return body.includes(token) || (compactToken && compactBody.includes(compactToken));
  }).length;

  const platformSignals = {
    Amazon: body.includes("s-search-result") || body.includes("a-price-whole"),
    Flipkart: body.includes("flipkart") && (body.includes("all categories") || body.includes("jsonld")),
    Myntra: body.includes("myntra") && (body.includes("product") || body.includes("discountedprice")),
    "Reliance Digital": body.includes("reliance") || body.includes("jiostore"),
  };

  return tokenHits >= Math.max(1, Math.ceil(queryTokens.length / 2)) && Boolean(platformSignals[platformName]);
};

const hasExplicitNoResults = (html, platformName) => {
  const body = String(html || "").toLowerCase();

  const genericNoResults = [
    "no results",
    "did not match any products",
    "0 results",
    "try checking your spelling",
    "we couldn't find",
  ];

  const platformNoResults = {
    Amazon: ["did not match any products"],
    Flipkart: ["did not match any products", "sorry, no results found", "no products found"],
    Myntra: ["no results found", "couldn't find products", "0 products"],
    "Reliance Digital": ["no results found", "couldn't find products", "0 products"],
  };

  const signals =
    platformName === "Amazon"
      ? platformNoResults[platformName] || []
      : [...genericNoResults, ...(platformNoResults[platformName] || [])];
  const hasListingSignals = Boolean(
    (platformName === "Amazon" && (body.includes("s-search-result") || body.includes("a-price-whole"))) ||
      (platformName === "Myntra" && (body.includes("product") || body.includes("discountedprice"))) ||
      (platformName === "Reliance Digital" && (body.includes("product") || body.includes("current_price"))),
  );

  return !hasListingSignals && signals.some((signal) => body.includes(signal));
};

const unavailablePlatform = (name, reason = "Price unavailable right now") => ({
  name,
  available: false,
  note: reason,
  basePrice: 0,
  shipping: 0,
  tax: 0,
  hiddenCharges: 0,
  hiddenFeeBreakdown: {
    platformFee: 0,
    paymentFee: 0,
    handlingFee: 0,
  },
  priceHistory: [],
  buyTiming: {
    recommendation: "Not available",
    low90d: 0,
    high90d: 0,
    changeVsLowPct: 0,
  },
  total: 0,
});

const availablePlatform = (name, productName, price, note = "") => {
  const basePrice = Math.round(price * 100) / 100;
  const fees = computeFeeBreakdown(name, basePrice);
  const priceHistory = generatePriceHistory(name, productName, fees.total);
  const buyTiming = buildBuyTiming(fees.total, priceHistory);

  return {
    name,
    available: true,
    note,
    basePrice,
    shipping: fees.shipping,
    tax: fees.tax,
    hiddenCharges: fees.hiddenCharges,
    hiddenFeeBreakdown: fees.hiddenFeeBreakdown,
    priceHistory,
    buyTiming,
    total: fees.total,
  };
};

const average = (values) => {
  if (!Array.isArray(values) || values.length === 0) {
    return null;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
};

const extractPriceFromRecord = (item) => {
  const directPrice = toNumber(
    item?.price || item?.current_price || item?.sale_price || item?.discountedPrice || item?.mrp,
  );
  if (directPrice && directPrice >= 100) {
    return directPrice;
  }

  const attributes = item?.attributes;
  if (attributes && typeof attributes === "object") {
    const attrEntries = Object.entries(attributes);
    for (const [key, value] of attrEntries) {
      if (/price|mrp|sale|offer/i.test(key)) {
        const parsed = toNumber(value);
        if (parsed && parsed >= 100) {
          return parsed;
        }
      }
    }
  }

  return null;
};

const extractAverageListingPrice = (html) => {
  const source = String(html || "");
  if (!source.trim()) {
    return null;
  }

  const prices = [];

  try {
    const trimmed = source.trim();
    if (trimmed.startsWith("{")) {
      const data = JSON.parse(trimmed);
      const items = data?.items || data?.products || data?.data || [];
      if (Array.isArray(items)) {
        for (const item of items.slice(0, 20)) {
          const price = extractPriceFromRecord(item);
          if (price && price >= 100) {
            prices.push(price);
          }
        }
      }
    }
  } catch (_error) {
    // Continue with regex extraction.
  }

  if (prices.length === 0) {
    const rawMatches = [
      ...source.matchAll(new RegExp(`${RUPEE_PATTERN}\\s*([\\d,]{3,})`, "gi")),
      ...source.matchAll(/"(?:price|current_price|sale_price|discountedPrice|mrp)"\s*:\s*"?([\d,]{3,})"?/gi),
      ...source.matchAll(/class="a-price-whole">([\d,]{3,})/gi),
    ];

    for (const match of rawMatches) {
      const price = toNumber(match[1]);
      if (price && price >= 100) {
        prices.push(price);
      }
      if (prices.length >= 20) {
        break;
      }
    }
  }

  const uniqueSorted = [...new Set(prices)].sort((a, b) => a - b);
  if (uniqueSorted.length === 0) {
    return null;
  }

  // Trim outliers by using the middle band when enough points exist.
  const start = uniqueSorted.length >= 8 ? 1 : 0;
  const end = uniqueSorted.length >= 8 ? uniqueSorted.length - 1 : uniqueSorted.length;
  const middleBand = uniqueSorted.slice(start, end);
  const avg = average(middleBand.length ? middleBand : uniqueSorted);
  return avg && avg >= 100 ? round2(avg) : null;
};

const parseFlipkart = async (html, queryTokens) => {
  try {
    const ldJson = html.match(/<script[^>]*id="jsonLD"[^>]*>([\s\S]*?)<\/script>/i)?.[1];
    if (!ldJson) {
      return null;
    }

    const data = JSON.parse(ldJson.trim());
    const items = Array.isArray(data) ? data.flatMap((entry) => entry?.itemListElement || []) : [];

    for (const item of items) {
      const title = normalizeSpaces(item?.name || "");
      const url = item?.url || "";
      if (!titleMatchesQuery(title, queryTokens) || !url) {
        continue;
      }

      const productUrl = url.startsWith("http") ? url : `https://www.flipkart.com${url}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      try {
        const response = await fetch(productUrl, {
          headers: SCRAPE_HEADERS,
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (!response.ok) {
          continue;
        }
        const productHtml = await response.text();
        const priceMatch =
          productHtml.match(/meta[^>]*property="(?:product:price:amount|og:price:amount)"[^>]*content="([\d,]+)"/i) ||
          productHtml.match(/"sellingPrice"\s*:\s*"?([\d,]{4,})/i) ||
          productHtml.match(/"price"\s*:\s*"?([\d,]{4,})/i) ||
          productHtml.match(/â‚¹\s*([\d,]{4,})/i);
        const price = toNumber(priceMatch?.[1]);
        if (price && price >= 1000) {
          return { basePrice: price };
        }
      } finally {
        clearTimeout(timeout);
      }
    }
  } catch (_error) {
    return null;
  }

  return null;
};

const parseMyntra = (html, queryTokens) => {
  try {
    const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
    if (nextDataMatch?.[1]) {
      try {
        const data = JSON.parse(nextDataMatch[1]);
        const listingRows = data?.props?.pageProps?.searchData?.results || data?.props?.pageProps?.searchData?.products || [];
        if (Array.isArray(listingRows)) {
          for (const item of listingRows) {
            const title = normalizeSpaces(item?.productName || item?.product || item?.name || item?.title || "");
            const price = toNumber(item?.discountedPrice || item?.price || item?.mrp || item?.landingPrice);
            const productUrl = normalizePlatformProductUrl(item?.landingPageUrl || item?.pdpUrl || item?.url, "Myntra");
            if (!titleMatchesQuery(title, queryTokens)) {
              continue;
            }
            if (price && price >= 500) {
              return { basePrice: price };
            }
            if (productUrl) {
              return { productUrl };
            }
          }
        }
      } catch (_parseErr) {
        // Continue to regex candidates.
      }
    }

    const jsonLdMatch = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
    if (jsonLdMatch?.[1]) {
      try {
        const data = JSON.parse(jsonLdMatch[1].trim());
        const items = data?.itemListElement || [];
        if (Array.isArray(items)) {
          for (const item of items) {
            const title = normalizeSpaces(item?.name || item?.item?.name || "");
            const productUrl = normalizePlatformProductUrl(item?.url || item?.item?.url, "Myntra");
            if (titleMatchesQuery(title, queryTokens) && productUrl) {
              return { productUrl };
            }
          }
        }
      } catch (_jsonLdErr) {
        // Continue to regex candidates.
      }
    }

    const candidates = [
      ...html.matchAll(/"productName"\s*:\s*"([^"\\]{6,220})"[\s\S]{0,420}?"discountedPrice"\s*:\s*"?([\d,]{3,})"?[\s\S]{0,260}?(?:"landingPageUrl"|"pdpUrl"|"url")\s*:\s*"([^"]+)"/gi),
      ...html.matchAll(/"productName"\s*:\s*"([^"\\]{6,220})"[\s\S]{0,420}?(?:"landingPageUrl"|"pdpUrl"|"url")\s*:\s*"([^"]+)"/gi),
      ...html.matchAll(new RegExp(`"title"\\s*:\\s*"([^"\\\\]{6,220})"[\\s\\S]{0,420}?"price"\\s*:\\s*"?([\\d,]{3,})"?[\\s\\S]{0,260}?(?:${RUPEE_PATTERN})?`, "gi")),
      ...html.matchAll(new RegExp(`title="([^"]{6,220})"[\\s\\S]{0,240}?${RUPEE_PATTERN}\\s*([\\d,]{3,})`, "gi")),
    ];

    for (const match of candidates) {
      const title = normalizeSpaces(match[1] || "");
      const price = toNumber(match[2]);
      const productUrl = normalizePlatformProductUrl(match[3], "Myntra");
      if (titleMatchesQuery(title, queryTokens) && price && price >= 500) {
        return { basePrice: price };
      }
      if (titleMatchesQuery(title, queryTokens) && productUrl) {
        return { productUrl };
      }
    }
  } catch (_error) {
    return null;
  }
  return null;
};

const parseMyntraProductPage = (html, queryTokens) => {
  try {
    const titleMatch =
      html.match(/"productName"\s*:\s*"([^"\\]{6,220})"/i) ||
      html.match(/"name"\s*:\s*"([^"\\]{6,220})"/i) ||
      html.match(/<title[^>]*>([^<]{6,220})<\/title>/i);

    const priceMatch =
      html.match(/"discountedPrice"\s*:\s*"?([\d,]{3,})"?/i) ||
      html.match(/"price"\s*:\s*"?([\d,]{3,})"?/i) ||
      html.match(new RegExp(`${RUPEE_PATTERN}\\s*([\\d,]{3,})`, "i"));

    const title = normalizeSpaces(titleMatch?.[1] || "");
    const price = toNumber(priceMatch?.[1]);

    if (titleMatchesQuery(title, queryTokens) && price && price >= 500) {
      return { basePrice: price };
    }
  } catch (_error) {
    return null;
  }
  return null;
};

const parseReliance = (html, queryTokens) => {
  try {
    const trimmed = String(html || "").trim();
    if (trimmed.startsWith("{")) {
      try {
        const data = JSON.parse(trimmed);
        const items = data?.items || data?.products || data?.data || [];
        if (Array.isArray(items)) {
          for (const item of items) {
            const title = normalizeSpaces(
              item?.product_name || item?.name || item?.title || item?.productTitle || item?.product_name || "",
            );
            const price = toNumber(
              item?.current_price || item?.price || item?.offer_price || item?.sale_price || item?.discountedPrice,
            );
            const productUrl = normalizePlatformProductUrl(
              item?.url || item?.pdp_url || item?.product_url || item?.slug || item?.link,
              "Reliance Digital",
            );
            if (!titleMatchesQuery(title, queryTokens)) {
              continue;
            }
            if (price && price >= 500) {
              return { basePrice: price };
            }
            if (productUrl) {
              return { productUrl };
            }
          }
        }
      } catch (_parseErr) {
        // Continue to regex candidates.
      }
    }

    const apiItemsMatch = html.match(/"items"\s*:\s*\[(\{[\s\S]*?\})\s*(?:,|\])/i) || html.match(/"products"\s*:\s*\[(\{[\s\S]*?\})\s*(?:,|\])/i);
    if (apiItemsMatch?.[1]) {
      try {
        const wrapped = `[{${apiItemsMatch[1].replace(/^\{/, "").replace(/\}$/, "")}}]`;
        const parsed = JSON.parse(wrapped);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const title = normalizeSpaces(item?.name || item?.product_name || item?.title || "");
            const price = toNumber(item?.price || item?.current_price || item?.discountedPrice);
            const productUrl = normalizePlatformProductUrl(item?.slug || item?.url || item?.link, "Reliance Digital");
            if (titleMatchesQuery(title, queryTokens) && price && price >= 500) {
              return { basePrice: price };
            }
            if (titleMatchesQuery(title, queryTokens) && productUrl) {
              return { productUrl };
            }
          }
        }
      } catch (_apiErr) {
        // fall through
      }
    }

    const candidates = [
      ...html.matchAll(/"product_name"\s*:\s*"([^"]{6,220})"[\s\S]{0,420}?"current_price"\s*:\s*"?([\d,]{3,})"?[\s\S]{0,260}?(?:"slug"|"url"|"pdp_url"|"product_url")\s*:\s*"([^"]+)"/gi),
      ...html.matchAll(/"product_name"\s*:\s*"([^"]{6,220})"[\s\S]{0,420}?"price"\s*:\s*"?([\d,]{3,})"?[\s\S]{0,260}?(?:"slug"|"url"|"pdp_url"|"product_url")\s*:\s*"([^"]+)"/gi),
      ...html.matchAll(/"name"\s*:\s*"([^"]{6,220})"[\s\S]{0,420}?"price"\s*:\s*"?([\d,]{3,})"?/gi),
      ...html.matchAll(new RegExp(`title="([^"]{6,220})"[\\s\\S]{0,240}?${RUPEE_PATTERN}\\s*([\\d,]{3,})`, "gi")),
    ];

    for (const match of candidates) {
      const title = normalizeSpaces(match[1] || "");
      const price = toNumber(match[2]);
      const productUrl = normalizePlatformProductUrl(match[3], "Reliance Digital");
      if (titleMatchesQuery(title, queryTokens) && price && price >= 500) {
        return { basePrice: price };
      }
      if (titleMatchesQuery(title, queryTokens) && productUrl) {
        return { productUrl };
      }
    }
  } catch (_error) {
    return null;
  }
  return null;
};

const parseRelianceProductPage = (html, queryTokens) => {
  try {
    const titleMatch =
      html.match(/"product_name"\s*:\s*"([^"]{6,220})"/i) ||
      html.match(/"name"\s*:\s*"([^"]{6,220})"/i) ||
      html.match(/<title[^>]*>([^<]{6,220})<\/title>/i);

    const priceMatch =
      html.match(/"current_price"\s*:\s*"?([\d,]{3,})"?/i) ||
      html.match(/"price"\s*:\s*"?([\d,]{3,})"?/i) ||
      html.match(new RegExp(`${RUPEE_PATTERN}\\s*([\\d,]{3,})`, "i"));

    const title = normalizeSpaces(titleMatch?.[1] || "");
    const price = toNumber(priceMatch?.[1]);

    if (titleMatchesQuery(title, queryTokens) && price && price >= 500) {
      return { basePrice: price };
    }
  } catch (_error) {
    return null;
  }
  return null;
};

const parseRelianceApiResponse = (html, queryTokens) => {
  try {
    const data = JSON.parse(String(html || "").trim());
    const items = data?.items || [];
    if (!Array.isArray(items)) {
      return null;
    }

    for (const item of items) {
      const title = normalizeSpaces(item?.name || item?.product_name || item?.title || "");
      const price = extractPriceFromRecord(item);
      const productUrl = normalizePlatformProductUrl(item?.slug || item?.url || item?.link, "Reliance Digital");

      if (!titleMatchesQuery(title, queryTokens)) {
        continue;
      }

      if (price && price >= 500) {
        return { basePrice: price };
      }

      if (productUrl) {
        return { productUrl };
      }
    }
  } catch (_error) {
    return null;
  }
  return null;
};

const amazonSearchPageParser = async (html, queryTokens) => {
  try {
    const titleMatches = [
      ...html.matchAll(/<span[^>]*class="[^"]*a-size-medium[^" ]*a-color-base[^" ]*a-text-normal[^" ]*"[^>]*>(.*?)<\/span>/gi),
      ...html.matchAll(/"name"\s*:\s*"([^"]{8,220})"/gi),
    ];

    for (const entry of titleMatches) {
      const title = normalizeSpaces(entry[1]);
      if (!titleMatchesQuery(title, queryTokens)) {
        continue;
      }

      const idx = html.indexOf(entry[0]);
      if (idx < 0) {
        continue;
      }
      const window = html.slice(Math.max(0, idx - 300), Math.min(html.length, idx + 2200));
      const priceMatch = window.match(/class="a-price-whole">([\d,]+)/i) || window.match(/â‚¹\s*([\d,]{4,})/i);
      const price = toNumber(priceMatch?.[1]);
      if (price && price >= 1000) {
        return { basePrice: price };
      }
    }
  } catch (_error) {
    return null;
  }
  return null;
};

const amazonParser = async (html, queryTokens) => {
  try {
    return await amazonSearchPageParser(html, queryTokens);
  } catch (_error) {
    return null;
  }
  return null;
};

const parseMeesho = (html, queryTokens) => {
  try {
    const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);

    if (nextDataMatch && nextDataMatch[1]) {
      try {
        const data = JSON.parse(nextDataMatch[1]);

        const results = data?.props?.pageProps?.initialState?.searchListing?.results;
        if (Array.isArray(results) && results.length > 0) {
          for (const item of results) {
            const title = normalizeSpaces(item?.productTitle || item?.title || item?.name || "");
            if (!titleMatchesQuery(title, queryTokens)) {
              continue;
            }
            const price = toNumber(item?.sellingPrice || item?.price || item?.minPrice);
            if (price && price >= 1000) {
              return { basePrice: price };
            }
          }
        }

        const products = data?.props?.pageProps?.initialState?.products?.data;
        if (Array.isArray(products) && products.length > 0) {
          for (const item of products) {
            const title = normalizeSpaces(item?.productTitle || item?.name || item?.title || "");
            if (!titleMatchesQuery(title, queryTokens)) {
              continue;
            }
            const price = toNumber(item?.sellingPrice || item?.price || item?.minPrice);
            if (price && price >= 1000) {
              return { basePrice: price };
            }
          }
        }
      } catch (_parseErr) {
        return null;
      }
    }
  } catch (_error) {
    return null;
  }
  return null;
};

const fetchRealMarketplacePrices = async (productName) => {
  try {
    const queryTokens = buildQueryTokens(productName);
    const electronicsQuery = isElectronicsQuery(productName, queryTokens);

    const platforms = [
      {
        name: "Amazon",
        url: `https://www.amazon.in/s?k=${encodeURIComponent(productName)}`,
        parse: (html) => amazonParser(html, queryTokens),
      },
      {
        name: "Flipkart",
        url: `https://www.flipkart.com/search?q=${encodeURIComponent(productName)}`,
        parse: (html) => parseFlipkart(html, queryTokens),
      },
      {
        name: "Myntra",
        url: `https://www.myntra.com/${encodeURIComponent(productName)}`,
        parse: (html) => parseMyntra(html, queryTokens),
      },
      {
        name: "Reliance Digital",
        url: `https://www.reliancedigital.in/ext/raven-api/catalog/v1.0/products?q=${encodeURIComponent(productName)}`,
        parse: (html) => parseRelianceApiResponse(html, queryTokens),
      },
    ];

    const results = await Promise.all(
      platforms.map(async (platform) => {
        try {
          if (platform.name === "Reliance Digital" && !electronicsQuery) {
            return unavailablePlatform(platform.name, "Electronics-only store: skipped for non-electronics product");
          }

          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
          let html = "";
          try {
            const response = await fetch(platform.url, {
              headers: SCRAPE_HEADERS,
              signal: controller.signal,
            });

            if (!response.ok) {
              return unavailablePlatform(platform.name, "Price unavailable right now");
            }

            html = await response.text();
          } finally {
            clearTimeout(timeout);
          }

          const product = await platform.parse(html);
          let resolvedProduct = product;

          if ((!resolvedProduct || !resolvedProduct.basePrice) && resolvedProduct?.productUrl) {
            const detailHtml = await fetchHtmlWithTimeout(resolvedProduct.productUrl, DETAIL_TIMEOUT_MS);
            if (detailHtml) {
              if (platform.name === "Myntra") {
                const detailParsed = parseMyntraProductPage(detailHtml, queryTokens);
                if (detailParsed?.basePrice) {
                  resolvedProduct = detailParsed;
                  debugPricing(platform.name, `Recovered price from product page: ${resolvedProduct.basePrice}`);
                }
              } else if (platform.name === "Reliance Digital") {
                const detailParsed = parseRelianceProductPage(detailHtml, queryTokens);
                if (detailParsed?.basePrice) {
                  resolvedProduct = detailParsed;
                  debugPricing(platform.name, `Recovered price from product page: ${resolvedProduct.basePrice}`);
                }
              }
            } else {
              debugPricing(platform.name, `Product-page follow failed: ${resolvedProduct.productUrl}`);
            }
          }

          if (resolvedProduct && Number.isFinite(resolvedProduct.basePrice) && resolvedProduct.basePrice > 0) {
            console.log(`[Pricing] âœ“ ${platform.name}: â‚¹${resolvedProduct.basePrice}`);
            return availablePlatform(platform.name, productName, resolvedProduct.basePrice);
          }

          const estimatedAveragePrice = extractAverageListingPrice(html);
          if (estimatedAveragePrice && estimatedAveragePrice > 0) {
            debugPricing(platform.name, `Using estimated average listing price fallback: ${estimatedAveragePrice}`);
            return availablePlatform(
              platform.name,
              productName,
              estimatedAveragePrice,
              "Estimated average listing price (exact live match unavailable)",
            );
          }

          const explicitNoResults = hasExplicitNoResults(html, platform.name);
          const likelyAvailable = likelyHasListingContent(html, queryTokens, platform.name);
          debugPricing(
            platform.name,
            `No usable price. explicitNoResults=${explicitNoResults} likelyAvailable=${likelyAvailable} htmlSize=${html.length}`,
          );
          if (platform.name === "Amazon") {
            return unavailablePlatform(platform.name, "Available on platform, but live price couldn't be extracted");
          }
          if (explicitNoResults) {
            return unavailablePlatform(platform.name, "Doesn't sell this product");
          }
          if (likelyAvailable) {
            return unavailablePlatform(platform.name, "Available on platform, but live price couldn't be extracted");
          }
          return unavailablePlatform(platform.name, "Price unavailable right now");
        } catch (error) {
          console.warn(`[Pricing] ${platform.name} fetch failed: ${error.message}`);
          return unavailablePlatform(platform.name, "Price unavailable right now");
        }
      }),
    );

    const byName = new Map(results.map((entry) => [entry.name, entry]));
    const ordered = PLATFORM_NAMES.map((name) => byName.get(name) || unavailablePlatform(name));

    console.log(`[Pricing] âœ“ Fetched marketplace availability for: ${productName}`);
    return ordered;
  } catch (error) {
    console.warn(`[Pricing] Scraper error: ${error.message}`);
    return PLATFORM_NAMES.map((name) => unavailablePlatform(name));
  }
};

const getComparison = async (req, res, next) => {
  try {
    const productName = (req.query.product || "").trim();
    if (!productName) {
      return res.status(400).json({ message: "Query parameter 'product' is required." });
    }

    const platforms = await fetchRealMarketplacePrices(productName);
    return res.json({
      productName,
      comparedAt: new Date().toISOString(),
      platforms,
    });
  } catch (error) {
    return next(error);
  }
};

const createSavedComparison = async (req, res, next) => {
  try {
    const created = await SavedComparison.create(req.body);
    return res.status(201).json(created);
  } catch (error) {
    return next(error);
  }
};

const getSavedComparisons = async (_req, res, next) => {
  try {
    const saved = await SavedComparison.find().sort({ savedAt: -1 }).lean();
    return res.json(saved);
  } catch (error) {
    return next(error);
  }
};

const getSavedComparisonById = async (req, res, next) => {
  try {
    const item = await SavedComparison.findById(req.params.id).lean();
    if (!item) {
      return res.status(404).json({ message: "Saved comparison not found." });
    }
    return res.json(item);
  } catch (error) {
    return next(error);
  }
};

const updateSavedComparison = async (req, res, next) => {
  try {
    const updated = await SavedComparison.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    }).lean();

    if (!updated) {
      return res.status(404).json({ message: "Saved comparison not found." });
    }

    return res.json(updated);
  } catch (error) {
    return next(error);
  }
};

const deleteSavedComparison = async (req, res, next) => {
  try {
    const deleted = await SavedComparison.findByIdAndDelete(req.params.id).lean();
    if (!deleted) {
      return res.status(404).json({ message: "Saved comparison not found." });
    }

    return res.json({ message: "Saved comparison deleted successfully." });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getComparison,
  createSavedComparison,
  getSavedComparisons,
  getSavedComparisonById,
  updateSavedComparison,
  deleteSavedComparison,
};

