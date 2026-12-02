import { describe, expect, it } from "bun:test";
import { classifyCrawler, classifyDatacenterVisitor, isBotUserAgent } from "./utils";

describe("isBotUserAgent", () => {
	it("flags search and AI crawlers", () => {
		expect(
			isBotUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"),
		).toBe(true);
		expect(
			isBotUserAgent(
				"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
			),
		).toBe(true);
		expect(isBotUserAgent("ClaudeBot/1.0 (+claudebot@anthropic.com)")).toBe(true);
	});

	it("flags headless browsers and HTTP libraries", () => {
		expect(isBotUserAgent("Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/120.0.0.0")).toBe(true);
		expect(isBotUserAgent("python-requests/2.31.0")).toBe(true);
		expect(isBotUserAgent("curl/8.4.0")).toBe(true);
		expect(isBotUserAgent("Scrapy/2.11 (+https://scrapy.org)")).toBe(true);
	});

	it("flags uptime monitors", () => {
		expect(isBotUserAgent("UptimeRobot/2.0")).toBe(true);
	});

	it("flags AI agents, Meta fetchers, audit tools and automation markers", () => {
		for (const ua of [
			"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
			"Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)",
			"Mozilla/5.0 (compatible; Claude-User/1.0; +Claude-User@anthropic.com)",
			"Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)",
			"meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
			"facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
			"Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse",
			"Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)",
			"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
			"Mozilla/5.0 (compatible; GoogleOther)",
			"Mozilla/5.0 zgrab/0.x",
		]) {
			expect(isBotUserAgent(ua)).toBe(true);
		}
	});

	it("gates every UA the crawler registry names", () => {
		for (const ua of [
			"ChatGPT-User/1.0",
			"OAI-SearchBot/1.0",
			"Claude-SearchBot/1.0",
			"DuckAssistBot/1.0",
			"cohere-ai",
			"MistralAI-User/1.0",
			"PanguBot",
			"ImageSift",
			"Diffbot/0.1",
			"YouBot",
		]) {
			expect(isBotUserAgent(ua)).toBe(true);
			expect(classifyCrawler(ua)?.category).not.toBe("other");
		}
	});

	it("keeps real browsers", () => {
		const macChrome =
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
		expect(isBotUserAgent(macChrome)).toBe(false);
		expect(
			isBotUserAgent(
				"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
			),
		).toBe(false);
	});

	it("treats the bare WhatsApp link-preview UA as a bot but in-app browser clicks as human", () => {
		// Link-preview fetcher: bare "WhatsApp/x.y", no Mozilla token.
		expect(isBotUserAgent("WhatsApp/2.24.12.79")).toBe(true);
		expect(isBotUserAgent("WhatsApp/2.23.20.0 A")).toBe(true);
		// Human clicks from the WhatsApp in-app browser (iOS ships the token
		// inside a real browser UA; Android's token-less WebView was never flagged).
		expect(
			isBotUserAgent(
				"Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/2.24.12.79",
			),
		).toBe(false);
		expect(
			isBotUserAgent(
				"Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119 Mobile Safari/537.36",
			),
		).toBe(false);
	});
	it("treats missing or empty user agents as bots", () => {
		expect(isBotUserAgent(null)).toBe(true);
		expect(isBotUserAgent(undefined)).toBe(true);
		expect(isBotUserAgent("")).toBe(true);
	});
});

describe("classifyCrawler", () => {
	it("names AI bots and their purpose", () => {
		expect(
			classifyCrawler(
				"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
			),
		).toEqual({ bot: "ChatGPT", category: "training" });
		expect(
			classifyCrawler("Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)"),
		).toEqual({ bot: "ChatGPT", category: "ai_answers" });
		expect(classifyCrawler("ClaudeBot/1.0 (+claudebot@anthropic.com)")).toEqual({
			bot: "Claude",
			category: "training",
		});
		expect(
			classifyCrawler(
				"Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
			),
		).toEqual({ bot: "Perplexity", category: "indexing" });
		expect(
			classifyCrawler("Mozilla/5.0 (compatible; DuckAssistBot/1.0; +https://duckduckgo.com)"),
		).toEqual({
			bot: "DuckDuckGo",
			category: "ai_answers",
		});
	});

	it("classifies the longer marker first (applebot-extended)", () => {
		expect(classifyCrawler("Mozilla/5.0 (compatible; Applebot-Extended/1.0)")).toEqual({
			bot: "Apple",
			category: "training",
		});
		expect(classifyCrawler("Mozilla/5.0 (compatible; Applebot/1.0)")).toEqual({
			bot: "Apple",
			category: "indexing",
		});
	});

	it("puts classic search bots in indexing", () => {
		expect(
			classifyCrawler("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"),
		).toEqual({ bot: "Google", category: "indexing" });
	});

	it("buckets non-AI bots as other", () => {
		expect(classifyCrawler("curl/8.4.0")).toEqual({ bot: "Other", category: "other" });
		expect(classifyCrawler("Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/120.0.0.0")).toEqual({
			bot: "Other",
			category: "other",
		});
		expect(classifyCrawler(null)).toEqual({ bot: "Unknown", category: "other" });
	});

	it("returns null for real browsers", () => {
		const chrome =
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
		expect(classifyCrawler(chrome)).toBeNull();
	});
});

describe("classifyDatacenterVisitor", () => {
	it("flags hosting and cloud networks that ship browser user agents", () => {
		expect(classifyDatacenterVisitor("DIGITALOCEAN-ASN")).toBe("DIGITALOCEAN-ASN");
		expect(classifyDatacenterVisitor("AMAZON-02")).toBe("AMAZON-02");
		expect(classifyDatacenterVisitor("MICROSOFT-CORP-MSN-AS-BLOCK")).toBe(
			"MICROSOFT-CORP-MSN-AS-BLOCK",
		);
		expect(classifyDatacenterVisitor("GOOGLE-CLOUD-PLATFORM")).toBe("GOOGLE-CLOUD-PLATFORM");
		expect(classifyDatacenterVisitor("Hetzner Online GmbH")).toBe("Hetzner Online GmbH");
		expect(classifyDatacenterVisitor("Vultr Holdings, LLC")).toBe("Vultr Holdings, LLC");
		expect(classifyDatacenterVisitor("M247 Europe SRL")).toBe("M247 Europe SRL");
	});

	it("flags Meta, Tencent, Huawei and ByteDance clouds seen in visitor data", () => {
		for (const org of [
			"Meta Platforms Ireland Limited",
			"Facebook, Inc.",
			"ACEVILLE PTE.LTD.",
			"16 COLLYER QUAY # 18-29 INCOME AT RAFFLES",
			"6 COLLYER QUAY",
			"Huawei-Cloud-SG",
			"Huawei Cloud Singapore Region",
			"Huawei Public Cloud Service (Huawei Software Technologies Ltd.Co)",
			"BYTEPLUS",
			"TeraSwitch Networks Inc.",
			"Beijing Sinnet Technology Co., Ltd.",
		]) {
			expect(classifyDatacenterVisitor(org)).toBe(org);
		}
	});

	it("flags hosting ASNs whatever the organization is called", () => {
		expect(classifyDatacenterVisitor("Some Reseller Pte Ltd", 132_203)).toBe(
			"Some Reseller Pte Ltd",
		);
		expect(classifyDatacenterVisitor(null, 32_934)).toBe("AS32934");
		expect(classifyDatacenterVisitor(undefined, 16_509)).toBe("AS16509");
		// Consumer networks and Private Relay egress (Cloudflare 13335, Akamai 20940) by number.
		expect(classifyDatacenterVisitor("PT Telekomunikasi Indonesia", 7713)).toBeNull();
		expect(classifyDatacenterVisitor(null, 20_940)).toBeNull();
		expect(classifyDatacenterVisitor(null, null)).toBeNull();
	});

	it("keeps consumer ISPs, mobile carriers, and missing geo untouched", () => {
		expect(classifyDatacenterVisitor("SINGTEL-AS-AP Singapore Telecom")).toBeNull();
		expect(classifyDatacenterVisitor("TELKOMNET-AS-AP PT Telkom Indonesia")).toBeNull();
		expect(classifyDatacenterVisitor("COMCAST-7922")).toBeNull();
		expect(classifyDatacenterVisitor("Deutsche Telekom AG")).toBeNull();
		expect(classifyDatacenterVisitor("Vodafone GmbH")).toBeNull();
		expect(classifyDatacenterVisitor("A1 Telekom Austria")).toBeNull();
		expect(
			classifyDatacenterVisitor("PT. Telekomunikasi Selular (Telkomsel) Indonesia"),
		).toBeNull();
		expect(classifyDatacenterVisitor("Biznet Networks")).toBeNull();
		expect(classifyDatacenterVisitor("Orange Espagne SA")).toBeNull();
		expect(classifyDatacenterVisitor("Charter Communications Inc")).toBeNull();
		expect(classifyDatacenterVisitor(null)).toBeNull();
		expect(classifyDatacenterVisitor(undefined)).toBeNull();
		expect(classifyDatacenterVisitor("")).toBeNull();
	});
});
