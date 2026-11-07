/**
 * export.ts — the ONLY module that touches the filesystem.
 *
 * Writes a `.tti` export of pages 100, 101, 300, 301 and 302 to `apps/sandbox/out`
 * (REQ-SB-017) so the architect can load them in the independent vbit2 loader.
 * Run with: pnpm --filter @atlas/sandbox export
 *
 * Pages 300/301/302 are the live sandbox pages (via buildSandboxPages). Pages 100
 * and 101 are built here locally from @atlas/editor/@atlas/teletext (NOT imported
 * from @atlas/mcp, to avoid a reverse app dependency); they mirror the showcase
 * layout — including the restored page-101 header + double-height title — but are
 * export artefacts for the loader, not the live seeded pages.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildIndexPage } from "@atlas/editor";
import {
  ABSENT_LINK,
  ALPHA_COLOUR_CODE,
  type FastextLink,
  PageBuilder,
  type TeletextPage,
  encodeTti,
  makePageAddress,
} from "@atlas/teletext";
import { buildSandboxPages } from "./index.js";

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "out");

function must<T>(
  r: { ok: true; value: T } | { ok: false; error: { code: string; reason: string } },
): T {
  if (!r.ok) throw new Error(`teletext builder error ${r.error.code}: ${r.error.reason}`);
  return r.value;
}

function indexBackLink(): FastextLink[] {
  const links: FastextLink[] = Array.from({ length: 6 }, () => ABSENT_LINK);
  const l100 = makePageAddress(1, 0x00, 0);
  if (l100.ok) links[5] = { present: true, address: l100.value };
  return links;
}

/** A page-100 index listing every showcase page (export artefact). */
function buildExportIndexPage(): TeletextPage {
  return buildIndexPage({
    rows: [
      { page: "101", label: "Decisions waiting", waiting: 1 },
      { page: "150", label: "Build status", waiting: 0 },
      { page: "199", label: "Connect your agent", waiting: 0 },
      { page: "300", label: "A day in the sandbox", waiting: 0 },
      { page: "301", label: "Before / after", waiting: 0 },
      { page: "302", label: "Real week", waiting: 0 },
    ],
  });
}

/** A page-101 decision page with a header + double-height title (export artefact). */
function buildExportDecisionPage(): TeletextPage {
  const builder = new PageBuilder(1, 0x01, 0); // 101
  builder.cycleTime(15);

  builder.row(0);
  must(builder.rawCell(ALPHA_COLOUR_CODE.green));
  must(builder.text("101  DECISIONS"));

  builder.row(1);
  must(builder.rawCell(ALPHA_COLOUR_CODE.cyan));
  must(builder.doubleHeight());
  must(builder.text("Sign payment EUR 12000"));

  builder.row(4);
  must(builder.rawCell(ALPHA_COLOUR_CODE.white));
  must(builder.text("ACME Ltd invoice 4471"));

  builder.row(22);
  must(builder.rawCell(ALPHA_COLOUR_CODE.yellow));
  must(builder.text("SEAL 0000de"));

  builder.row(24);
  must(builder.rawCell(ALPHA_COLOUR_CODE.red));
  must(builder.text("Sign "));
  must(builder.rawCell(ALPHA_COLOUR_CODE.green));
  must(builder.text("Later "));
  must(builder.rawCell(ALPHA_COLOUR_CODE.yellow));
  must(builder.text("Skip "));

  must(builder.fastextLinks(indexBackLink()));
  return builder.build();
}

function main(): void {
  mkdirSync(OUT_DIR, { recursive: true });

  const [day, beforeAfter, realWeek] = buildSandboxPages();
  const byNum: Record<string, TeletextPage> = {
    "100": buildExportIndexPage(),
    "101": buildExportDecisionPage(),
    "300": day as TeletextPage,
    "301": beforeAfter as TeletextPage,
    "302": realWeek as TeletextPage,
  };

  for (const num of ["100", "101", "300", "301", "302"]) {
    const page = byNum[num];
    if (!page) continue;
    const file = join(OUT_DIR, `${num}.tti`);
    writeFileSync(file, encodeTti(page), "utf8");
    process.stdout.write(`wrote ${file}\n`);
  }
}

main();
