#!/usr/bin/env bun
/**
 * Re-judges stored sessions against the current bot rules (src/worker/lib/bot-detection.ts)
 * and makes events and visitor profiles follow, through the same reclassifyBots()
 * the hourly cron runs on the last 36 hours. Run it after a rule change to clean
 * older rows, e.g. datacenter networks added to DATACENTER_AS_ORGS.
 *
 *   bun scripts/reclassify-bots.ts [--remote|--local] [--site=<id>] [--since=<ISO date>] [--apply]
 *
 * Without --apply it only READS: per site it prints how many sessions the rules
 * call bots, how many would be newly flagged or cleared, and the count per reason.
 * With --apply it writes the verdicts. Running it twice changes nothing. Needs the
 * sessions.asn column (schema v29): deploy first, then run it.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { d1Execute, d1Select, type D1Target } from "./d1";
import { reclassifyBots } from "../src/worker/lib/bot-reclassify";

const args = new Map(
	process.argv.slice(2).map((a) => {
		const [key, value] = a.replace(/^--/, "").split("=");
		return [key as string, value ?? "true"] as const;
	}),
);
const target: D1Target = args.has("local") ? "--local" : "--remote";
const apply = args.has("apply");
const sinceIso = args.get("since");

const PARAM_RE = /\?(\d+)/g;

function literal(value: unknown): string {
	if (value === null || value === undefined) return "NULL";
	if (typeof value === "number" || typeof value === "bigint") return String(value);
	if (typeof value === "boolean") return value ? "1" : "0";
	return `'${String(value).replaceAll("'", "''")}'`;
}

/** Inlines `?N` parameters: wrangler's --command takes no bindings. */
function inline(statement: string, params: unknown[]): string {
	return statement.replace(PARAM_RE, (_, n: string) => literal(params[Number(n) - 1]));
}

interface ShimStatement {
	sql: string;
	bind: (...params: unknown[]) => ShimStatement;
	all: <T>() => Promise<{ results: T[] }>;
	run: () => Promise<void>;
}

function statement(sql: string): ShimStatement {
	return {
		sql,
		bind: (...params) => statement(inline(sql, params)),
		all: async <T>() => ({ results: d1Select<T>(target, sql) }),
		run: async () => {
			d1Execute(target, "--command", sql);
		},
	};
}

/** The slice of the D1 binding reclassifyBots uses, backed by `wrangler d1 execute`. */
const d1 = {
	prepare: statement,
	batch: async (statements: ShimStatement[]) => {
		if (statements.length === 0) return [];
		const file = join(mkdtempSync(join(tmpdir(), "reclassify-bots-")), "batch.sql");
		writeFileSync(file, `${statements.map((s) => s.sql).join(";\n")};\n`);
		d1Execute(target, "--file", file);
		return [];
	},
} as unknown as D1Database;

const siteIds = args.has("site")
	? [args.get("site") as string]
	: d1Select<{ site_id: string }>(target, "SELECT DISTINCT site_id FROM sessions").map(
			(r) => r.site_id,
		);

let flagged = 0;
let unflagged = 0;
for (const siteId of siteIds) {
	const result = await reclassifyBots(d1, { siteId, sinceIso, dryRun: !apply });
	flagged += result.flagged;
	unflagged += result.unflagged;
	console.log(
		`${siteId}: ${result.sessions} session(s), ${result.bots} bot(s); ` +
			`${result.flagged} newly flagged, ${result.unflagged} cleared; ${JSON.stringify(result.byReason)}`,
	);
}
console.log(
	`Total: ${flagged} newly flagged, ${unflagged} cleared across ${siteIds.length} site(s).`,
);
console.log(apply ? "Applied." : "Dry run: nothing changed. Re-run with --apply to write.");
