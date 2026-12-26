// Company logos (2026-12-26). Lookups over the manifest that scripts/logos/build.py writes; tests in
// scripts/logos.test.ts. Build time only: it holds the whole manifest and reads files, so never import it
// from an on-demand route (those use lib/logos-view.ts and show the ticker badge).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import manifest from "../data/logos.json";
import type { LogoCell, LogoPicture } from "./logos-view";

export interface Logo {
  name: string; tickers: string[]; order: number;
  logoPath: string; format: string; width: number; height: number; updatedAt: string;
  source: string; site: string; sourceUrl: string; picture: string; stamp: string;
  sheet: number; cell: number;
}
export interface LogoBook { sheets: string[]; logos: Record<string, Logo> }
const BOOK = manifest as unknown as LogoBook;

/** What a page knows about the company: its SEC number, or only a share's ticker (a stock Congress reported). */
export interface LogoSubject { cik?: string | null; ticker?: string | null; type?: string | null }

const dotted = (t: string) => t.toUpperCase().replace(/-/g, ".");
const byTicker = new WeakMap<LogoBook, Map<string, Logo>>();
function tickers(book: LogoBook): Map<string, Logo> {
  let m = byTicker.get(book);
  if (!m) { m = new Map(Object.values(book.logos).flatMap((l) => l.tickers.map((t) => [dotted(t), l] as const))); byTicker.set(book, m); }
  return m;
}

/** By SEC number first. A ticker counts only for a share: an option or a fund can carry the same letters. */
export function logoFor(s: LogoSubject, book: LogoBook = BOOK): Logo | null {
  const cik = s.cik?.replace(/\D/g, "");
  if (cik) return book.logos[cik.padStart(10, "0")] ?? null;
  if (!s.ticker || (s.type && s.type !== "equity" && s.type !== "adr")) return null;
  return tickers(book).get(dotted(s.ticker)) ?? null;
}

export function logoCell(s: LogoSubject, book: LogoBook = BOOK): LogoCell | null {
  const l = logoFor(s, book);
  const sheet = l && book.sheets[l.sheet];
  return l && sheet ? { sheet, cell: l.cell } : null;
}

/** The header picture. It is written into the page, so it costs no request and no file of its own. */
export function logoPicture(s: LogoSubject): LogoPicture | null {
  const l = logoFor(s), c = logoCell(s);
  if (!l || !c) return null;
  // The build runs in web/ (npm workspace); the tests run in the repo root.
  for (const root of [".", "web"]) {
    try { return { ...c, src: `data:image/webp;base64,${readFileSync(resolve(root, `.${l.logoPath}`)).toString("base64")}` }; } catch { /* next */ }
  }
  throw new Error(`logo file missing: ${l.logoPath}`);
}
export const logoCount = (book: LogoBook = BOOK): number => Object.keys(book.logos).length;
export const logoSheets = (book: LogoBook = BOOK): string[] => book.sheets;
