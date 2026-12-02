/** Workers caps PBKDF2 at 100k iterations. */
export const PBKDF2_ITERATIONS = 100_000;

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(password),
		"PBKDF2",
		false,
		["deriveBits"],
	);
	const bits = await crypto.subtle.deriveBits(
		{ name: "PBKDF2", hash: "SHA-256", salt, iterations },
		key,
		256,
	);
	return new Uint8Array(bits);
}

function constantTimeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

/** Salted PBKDF2-SHA256, stored as `pbkdf2$<iterations>$<salt b64>$<hash b64>`. */
export async function hashPassword(password: string): Promise<string> {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
	return `pbkdf2$${PBKDF2_ITERATIONS}$${toB64(salt)}$${toB64(hash)}`;
}

/** Pre-PBKDF2 format: unsalted SHA-256, base64. Only ever verified, never written. */
async function legacySha256(password: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password));
	return toB64(new Uint8Array(digest));
}

/**
 * Verify against either stored format. `needsRehash` is true for legacy
 * hashes and weaker iteration counts so login can upgrade them in place.
 */
export async function verifyPassword(
	password: string,
	stored: string | null | undefined,
): Promise<{ ok: boolean; needsRehash: boolean }> {
	if (!stored || typeof password !== "string") return { ok: false, needsRehash: false };
	if (stored.startsWith("pbkdf2$")) {
		const [, iter, salt, hash] = stored.split("$");
		const iterations = Number(iter);
		if (!salt || !hash || !Number.isInteger(iterations) || iterations <= 0) {
			return { ok: false, needsRehash: false };
		}
		const derived = toB64(await pbkdf2(password, fromB64(salt), iterations));
		const ok = constantTimeEqual(derived, hash);
		return { ok, needsRehash: ok && iterations < PBKDF2_ITERATIONS };
	}
	const ok = constantTimeEqual(await legacySha256(password), stored);
	return { ok, needsRehash: ok };
}

/** Canonical form for account emails: trimmed, lowercased. */
export function normalizeEmail(raw: unknown): string {
	return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function generateApiKey(type: "session" | "account" | "site" = "session"): {
	key: string;
	prefix: string;
} {
	const bytes = new Uint8Array(32);
	crypto.getRandomValues(bytes);
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
	const prefixMap = { session: "kp_", account: "rvt_", site: "rv_" };
	const key = `${prefixMap[type]}${hex}`;
	const prefix = key.slice(0, 7);
	return { key, prefix };
}

export async function hashToken(token: string): Promise<string> {
	const encoder = new TextEncoder();
	const data = encoder.encode(token);
	const hashBuffer = await crypto.subtle.digest("SHA-256", data);
	return Array.from(new Uint8Array(hashBuffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function generateId(): string {
	return crypto.randomUUID();
}

// Known crawler / bot / headless user-agent markers. Matched case-insensitively as
// substrings of the User-Agent header. Kept as a plain list so it stays greppable —
// add specific products, not broad words ("bot" alone matches legit UX strings).
const BOT_UA_MARKERS = [
	// Search & AI crawlers
	"googlebot",
	"bingbot",
	"duckduckbot",
	"yandexbot",
	"yandeximages",
	"baiduspider",
	"sogou",
	"slurp",
	"applebot",
	"petalbot",
	"bytespider",
	"gptbot",
	"claudebot",
	"ccbot",
	"anthropic-ai",
	"perplexitybot",
	"perplexity-user",
	"google-extended",
	"googleother",
	"google-inspectiontool",
	"adsbot-google",
	"mediapartners-google",
	"storebot-google",
	"feedfetcher-google",
	"amazonbot",
	"chatgpt-user",
	"oai-searchbot",
	"claude-user",
	"claude-searchbot",
	"duckassistbot",
	"meta-externalagent",
	"meta-externalfetcher",
	"facebookexternalhit",
	"facebookcatalog",
	"cohere-ai",
	"mistralai",
	"pangubot",
	"imagesift",
	"diffbot",
	"youbot",
	"timpibot",
	"ai2bot",
	"omgili",
	"img2dataset",
	"msnbot",
	"seznambot",
	"qwantbot",
	"ia_archiver",
	"archive.org_bot",
	"twitterbot",
	"linkedinbot",
	"embedly",
	"discordapp",
	"telegrambot",
	"slack-imglib",
	"preview",
	// SEO tools
	"ahrefsbot",
	"semrushbot",
	"mj12bot",
	"dotbot",
	"serpstatbot",
	"screaming frog",
	"dataforseo",
	// Headless browsers & automation frameworks
	"headless",
	"selenium",
	"webdriver",
	"phantomjs",
	"slimerjs",
	"puppeteer",
	"playwright",
	"lighthouse",
	"pagespeed",
	"chrome-lighthouse",
	"gtmetrix",
	"ptst/",
	// HTTP libraries & scrapers (no real browser sends these)
	"python-requests",
	"python-urllib",
	"aiohttp",
	"httpx",
	"scrapy",
	"httrack",
	"libwww-perl",
	"curl/",
	"wget/",
	"go-http-client",
	"okhttp",
	"apache-httpclient",
	"java/",
	"node-fetch",
	"axios/",
	"gaxios",
	// Uptime monitors & synthetic checks
	"uptimerobot",
	"pingdom",
	"betteruptime",
	"statuscake",
	"site24x7",
	"cron-job.org",
	// Internet-wide scanners
	"zgrab",
	"masscan",
	"nuclei",
	"censysinspect",
	"expanse",
	"bitsightbot",
	"nmap",
];

const BOT_UA_RE = new RegExp(BOT_UA_MARKERS.join("|"), "i");

/** True when the request looks like a crawler or headless client rather than a human. */
export function isBotUserAgent(ua: string | null | undefined): boolean {
	// Real browsers always send User-Agent; an absent one means a scripted client.
	if (!ua) return true;
	// WhatsApp's link-preview fetcher sends a bare "WhatsApp/x.y" UA with no
	// Mozilla token. Human clicks from the WhatsApp in-app browser send a real
	// browser UA that may also carry the token (iOS) — those are visitors, and
	// track.ts overrides their browser so source attribution can classify them.
	if (/^whatsapp\//i.test(ua)) return true;
	return BOT_UA_RE.test(ua);
}

export type CrawlerCategory = "ai_answers" | "indexing" | "training" | "other";

export interface CrawlerClassification {
	bot: string;
	category: CrawlerCategory;
}

// AI-crawler registry: marker (substring, case-insensitive) -> product + purpose.
// Purposes follow each vendor's documented crawler list. Order matters only for
// overlapping markers (longer form first, e.g. applebot-extended before applebot).
const AI_CRAWLERS: Array<{ marker: string; bot: string; category: CrawlerCategory }> = [
	// OpenAI
	{ marker: "chatgpt-user", bot: "ChatGPT", category: "ai_answers" },
	{ marker: "oai-searchbot", bot: "ChatGPT", category: "indexing" },
	{ marker: "gptbot", bot: "ChatGPT", category: "training" },
	// Anthropic
	{ marker: "claude-user", bot: "Claude", category: "ai_answers" },
	{ marker: "claude-searchbot", bot: "Claude", category: "indexing" },
	{ marker: "claudebot", bot: "Claude", category: "training" },
	{ marker: "anthropic-ai", bot: "Claude", category: "training" },
	// Google / Gemini
	{ marker: "google-extended", bot: "Gemini", category: "training" },
	{ marker: "googlebot", bot: "Google", category: "indexing" },
	// Apple (applebot-extended must precede applebot — substring)
	{ marker: "applebot-extended", bot: "Apple", category: "training" },
	{ marker: "applebot", bot: "Apple", category: "indexing" },
	// Perplexity
	{ marker: "perplexity-user", bot: "Perplexity", category: "ai_answers" },
	{ marker: "perplexitybot", bot: "Perplexity", category: "indexing" },
	// DuckDuckGo
	{ marker: "duckassistbot", bot: "DuckDuckGo", category: "ai_answers" },
	{ marker: "duckduckbot", bot: "DuckDuckGo", category: "indexing" },
	// Model trainers
	{ marker: "meta-externalagent", bot: "Meta AI", category: "training" },
	{ marker: "bytespider", bot: "ByteDance", category: "training" },
	{ marker: "ccbot", bot: "Common Crawl", category: "training" },
	{ marker: "amazonbot", bot: "Amazon", category: "training" },
	{ marker: "cohere-ai", bot: "Cohere", category: "training" },
	{ marker: "mistralai-training", bot: "Mistral", category: "training" },
	{ marker: "mistralai-user", bot: "Mistral", category: "ai_answers" },
	{ marker: "pangubot", bot: "Huawei", category: "training" },
	{ marker: "imagesift", bot: "Hive", category: "training" },
	{ marker: "diffbot", bot: "Diffbot", category: "training" },
	{ marker: "youbot", bot: "You.com", category: "ai_answers" },
];

const AI_CRAWLERS_LOWER = AI_CRAWLERS.map((c) => ({
	marker: c.marker.toLowerCase(),
	bot: c.bot,
	category: c.category,
}));

/**
 * Classify a User-Agent as a crawler hit. Returns null for real browsers.
 * AI products get a named bot + purpose (ai_answers / indexing / training);
 * every other bot (headless, scrapers, monitors, social previews) falls into
 * the "other" bucket.
 */
export function classifyCrawler(ua: string | null | undefined): CrawlerClassification | null {
	if (!ua) return { bot: "Unknown", category: "other" };
	const lower = ua.toLowerCase();
	for (const c of AI_CRAWLERS_LOWER) {
		if (lower.includes(c.marker)) return { bot: c.bot, category: c.category };
	}
	if (isBotUserAgent(ua)) return { bot: "Other", category: "other" };
	return null;
}

// Hosting/cloud network organizations. Automation that ships a real browser UA
// cannot be caught by the marker list above, so the network is the remaining
// signal. Matched case-insensitively as substrings of Cloudflare's
// `asOrganization`. Consumer ISP orgs must never appear here: those are people.
// This list is the tuning knob; add an org only after seeing it carry traffic
// that never scrolls, clicks or stays. It is also what re-judges stored
// sessions (sessions.as_org), so it must cover the names, not just the ASNs.
const DATACENTER_AS_ORGS = [
	"digitalocean",
	"amazon",
	"microsoft",
	"google cloud",
	"google-cloud",
	"google llc",
	"youtube, llc",
	// Meta's crawlers render pages with a real mobile UA from its own data centres
	// (Prineville, Hillsboro, Gallatin, DeKalb, Sandston, Fort Worth...).
	"meta platforms",
	"facebook",
	"ovh",
	"hetzner",
	"contabo",
	"linode",
	"akamai connected cloud",
	"vultr",
	"the constant company",
	"oracle",
	"alibaba",
	"tencent",
	// Tencent Cloud's Singapore registrant (AS139341/AS132203); its ranges are
	// often published under the office address instead of a company name.
	"aceville",
	"collyer quay",
	"huawei cloud",
	"huawei-cloud",
	"huawei clouds",
	"huawei public cloud",
	"bytedance",
	"byteplus",
	// Operators of AWS China (Beijing and Ningxia regions).
	"sinnet",
	"guanghuan xinwang",
	"scaleway",
	"leaseweb",
	"colocrossing",
	"hostwinds",
	"m247",
	"datacamp",
	"datapacket",
	"choopa",
	"gcore",
	"upcloud",
	"kamatera",
	"ionos",
	"netcup",
	"worldstream",
	"i3d",
	"servers.com",
	"zenlayer",
	"rackspace",
	"liquidweb",
	"hostinger",
	"namecheap",
	"godaddy",
	"teraswitch",
	"logicweb",
	"hostroyale",
	"xtom",
	"globaltelehost",
	"code200",
	"hivelocity",
	"psychz",
	"quadranet",
	"fastly",
	"bunny",
	"cloudflare",
	"backblaze",
	"wasabi",
	"fly.io",
	"heroku",
	"vercel",
	"netlify",
	"hubspot",
	"censys",
	"shodan",
	"shadowserver",
	"proofpoint",
	"mimecast",
];

/**
 * Hosting/cloud autonomous systems, by number (Cloudflare's `request.cf.asn`).
 * The number catches ranges whose `asOrganization` is an address or a reseller
 * name. Curated, not exhaustive: only networks that sell servers or run
 * crawlers, never one that also carries consumer or corporate-VPN users
 * (Cloudflare 13335 and Akamai 20940 carry iCloud Private Relay and WARP).
 */
export const DATACENTER_ASNS: ReadonlySet<number> = new Set([
	// Amazon / AWS
	16_509, 14_618, 8987,
	// Google, Google Cloud, YouTube
	15_169, 396_982, 19_527, 36_040, 43_515,
	// Microsoft / Azure
	8075, 8068, 8069,
	// Meta
	32_934, 63_293, 54_115,
	// Apple (Applebot)
	714, 6185,
	// Alibaba Cloud
	45_102, 37_963, 134_963,
	// Tencent Cloud (AS139341 is Aceville, Tencent's Singapore registrant)
	132_203, 45_090, 139_341,
	// Huawei Cloud
	136_907, 55_990,
	// ByteDance / BytePlus
	396_986, 138_699,
	// Oracle Cloud
	31_898,
	// DigitalOcean, Linode (Akamai Connected Cloud), Vultr
	14_061, 63_949, 20_473,
	// OVH, Hetzner, Contabo, Scaleway
	16_276, 35_540, 24_940, 213_230, 51_167, 12_876,
	// Leaseweb, M247, Datacamp/CDN77, Hostinger, Zenlayer, G-Core
	60_781, 16_265, 28_753, 9009, 60_068, 47_583, 21_859, 199_524,
	// UpCloud, IONOS, netcup, Worldstream, i3D, servers.com
	202_053, 8560, 197_540, 49_981, 49_544, 7979,
	// ColoCrossing, Hostwinds, Hivelocity, Psychz, QuadraNet, TeraSwitch
	36_352, 54_290, 29_802, 40_676, 8100, 397_423,
]);

/**
 * True when the request's network is a hosting/cloud provider rather than a
 * consumer ISP. Returns a label for the crawler log (the organization name, or
 * `AS<number>` when only the number matched) or null for networks treated as
 * human. Both values come from Cloudflare's `request.cf`; they are undefined in
 * local dev and in tests.
 */
export function classifyDatacenterVisitor(
	asOrganization: string | null | undefined,
	asn?: number | null,
): string | null {
	if (asOrganization) {
		const lower = asOrganization.toLowerCase();
		if (DATACENTER_AS_ORGS.some((org) => lower.includes(org))) return asOrganization;
	}
	if (typeof asn === "number" && DATACENTER_ASNS.has(asn)) return asOrganization || `AS${asn}`;
	return null;
}

export function getDateRange(range: string): { start: Date; end: Date } {
	const end = new Date();
	const start = new Date();

	if (range.includes(",")) {
		const parts = range.split(",");
		const s = new Date(parts[0] ?? "");
		const e = new Date(parts[1] ?? "");
		if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
			return { start: s, end: e };
		}
	}

	switch (range) {
		case "7d":
			start.setDate(start.getDate() - 7);
			break;
		case "30d":
			start.setDate(start.getDate() - 30);
			break;
		case "90d":
			start.setDate(start.getDate() - 90);
			break;
		case "24h":
			start.setHours(start.getHours() - 24);
			break;
		default:
			start.setDate(start.getDate() - 7);
	}

	return { start, end };
}

/**
 * Infer a country code from an IANA timezone string.
 * Used as a fallback when Cloudflare CF-IPCountry is not available.
 * Only covers the most common timezone-to-country mappings.
 */
const tzCountryMap: Record<string, string> = {
	"America/New_York": "US",
	"America/Chicago": "US",
	"America/Denver": "US",
	"America/Los_Angeles": "US",
	"America/Phoenix": "US",
	"America/Anchorage": "US",
	"Pacific/Honolulu": "US",
	"America/Indiana/Indianapolis": "US",
	"Europe/London": "GB",
	"Europe/Dublin": "IE",
	"Europe/Paris": "FR",
	"Europe/Berlin": "DE",
	"Europe/Madrid": "ES",
	"Europe/Rome": "IT",
	"Europe/Amsterdam": "NL",
	"Europe/Brussels": "BE",
	"Europe/Zurich": "CH",
	"Europe/Vienna": "AT",
	"Europe/Stockholm": "SE",
	"Europe/Oslo": "NO",
	"Europe/Copenhagen": "DK",
	"Europe/Helsinki": "FI",
	"Europe/Warsaw": "PL",
	"Europe/Prague": "CZ",
	"Europe/Budapest": "HU",
	"Europe/Bucharest": "RO",
	"Europe/Athens": "GR",
	"Europe/Lisbon": "PT",
	"Asia/Jakarta": "ID",
	"Asia/Makassar": "ID",
	"Asia/Jayapura": "ID",
	"Asia/Bangkok": "TH",
	"Asia/Ho_Chi_Minh": "VN",
	"Asia/Manila": "PH",
	"Asia/Kuala_Lumpur": "MY",
	"Asia/Singapore": "SG",
	"Asia/Tokyo": "JP",
	"Asia/Seoul": "KR",
	"Asia/Shanghai": "CN",
	"Asia/Hong_Kong": "HK",
	"Asia/Taipei": "TW",
	"Asia/Kolkata": "IN",
	"Asia/Karachi": "PK",
	"Asia/Dhaka": "BD",
	"Asia/Dubai": "AE",
	"Asia/Riyadh": "SA",
	"Asia/Tehran": "IR",
	"Australia/Sydney": "AU",
	"Australia/Melbourne": "AU",
	"Australia/Brisbane": "AU",
	"Australia/Perth": "AU",
	"Australia/Adelaide": "AU",
	"Pacific/Auckland": "NZ",
	"America/Toronto": "CA",
	"America/Vancouver": "CA",
	"America/Edmonton": "CA",
	"America/Winnipeg": "CA",
	"America/Halifax": "CA",
	"America/Mexico_City": "MX",
	"America/Sao_Paulo": "BR",
	"America/Buenos_Aires": "AR",
	"America/Lima": "PE",
	"America/Bogota": "CO",
	"America/Santiago": "CL",
	"Africa/Cairo": "EG",
	"Africa/Lagos": "NG",
	"Africa/Johannesburg": "ZA",
	"Africa/Nairobi": "KE",
	"Africa/Casablanca": "MA",
	"Africa/Accra": "GH",
	"Africa/Addis_Ababa": "ET",
};

export function countryFromTimezone(tz: string | null | undefined): string | null {
	if (!tz) return null;
	return tzCountryMap[tz] ?? null;
}
