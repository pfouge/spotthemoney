// npx tsx --test scripts/logos.test.ts
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { logoCell, logoFor, logoPicture, type Logo, type LogoBook } from "../web/src/lib/logos";
import { badgeText, cellAt, plainName } from "../web/src/lib/logos-view";
import manifest from "../web/src/data/logos.json";

const logo = { name: "Berkshire", tickers: ["BRK-B", "BRK-A"], sheet: 0, cell: 23 } as unknown as Logo;
const book: LogoBook = { sheets: ["/logos/sheet-0-aa.webp"], logos: { "0001067983": logo } };

test("a logo is found by SEC number, then by a share's ticker", () => {
  assert.equal(logoFor({ cik: "1067983" }, book), logo);
  assert.equal(logoFor({ cik: "1067984", ticker: "BRK.B" }, book), null, "the number decides when there is one");
  assert.equal(logoFor({ ticker: "brk.b", type: "equity" }, book), logo);
  assert.equal(logoFor({ ticker: "BRK.B", type: "option" }, book), null);
  assert.equal(logoFor({ ticker: "BRK.B", type: "etf" }, book), null);
  assert.equal(logoFor({}, book), null);
  assert.deepEqual(logoCell({ cik: "1067983" }, book), { sheet: "/logos/sheet-0-aa.webp", cell: 23 });
});

test("badge letters and sheet cells", () => {
  assert.equal(badgeText("googl", "lg"), "GOOGL");
  assert.equal(badgeText("BRK.B", "lg"), "BRK.B");
  assert.equal(badgeText("ABCDEFG", "lg"), "ABCDE");
  assert.equal(badgeText("nvda", "sm"), "N");
  assert.equal(badgeText("", "sm"), "?");
  assert.deepEqual(cellAt(23), { x: 3, y: 2 });
});

test("alt text names", () => {
  for (const [a, b] of [["MICROSOFT CORP", "Microsoft"], ["Apple Inc.", "Apple"], ["AMAZON COM INC", "Amazon COM"], ["AT&T INC.", "AT&T"], ["BANK OF AMERICA CORP /DE/", "Bank of America"], ["Seagate Technology Holdings plc", "Seagate Technology Holdings"], ["3M CO", "3M"], ["CO", "CO"]] as const)
    assert.equal(plainName(a), b);
});

test("the manifest in the repo: every file is there, nothing is left over", () => {
  const m = manifest as unknown as LogoBook, want = new Set<string>(), cells = new Set<string>();
  for (const [cik, l] of Object.entries(m.logos)) {
    assert.match(cik, /^\d{10}$/);
    assert.match(l.logoPath, new RegExp(`^/src/assets/logos/${cik}-[0-9a-f]{8}\\.webp$`));
    assert.deepEqual([l.format, l.width, l.height], ["webp", 128, 128], cik);
    assert.match(l.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(l.sourceUrl, /^https?:\/\//, cik);
    assert.ok(m.sheets[l.sheet] && l.cell >= 0 && l.cell < 100, cik);
    assert.ok(!cells.has(`${l.sheet}:${l.cell}`), `${cik}: cell used twice`);
    cells.add(`${l.sheet}:${l.cell}`);
    want.add(l.logoPath.split("/").pop()!);
    const file = readFileSync(`web${l.logoPath}`);
    assert.equal(file.subarray(8, 12).toString(), "WEBP", cik);
    assert.ok(file.length < 24_000, `${cik}: ${file.length} bytes, and it is written into the page`);
    assert.ok(logoPicture({ cik })!.src.startsWith("data:image/webp;base64,"));
  }
  const files = (d: string) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(".webp")) : []);
  assert.deepEqual(files("web/src/assets/logos").filter((f) => !want.has(f)), []);
  assert.deepEqual(files("web/public/logos").map((f) => `/logos/${f}`).sort(), [...m.sheets].sort());
});

test("no on-demand code can reach the manifest", () => {
  for (const f of ["components/OdPageView.astro", "components/TxnTable.astro", "components/CompanyLogo.astro", "lib/logos-view.ts", "scripts/ui.ts"])
    assert.doesNotMatch(readFileSync(`web/src/${f}`, "utf8"), /from "[^"]*\/logos"/, f);
});
