// What the logo box needs, with no manifest in it: safe in the browser and in on-demand routes.
/** A small copy on a shared sheet: the sheet's address and the cell, counted across ten columns. */
export interface LogoCell { sheet: string; cell: number }
/** `src` is the 128 px picture as a data address, for a page header. */
export interface LogoPicture extends LogoCell { src: string }

export const SHEET_COLS = 10;
/** The sheet's offset, in cells, that brings `cell` into the box. */
export const cellAt = (cell: number) => ({ x: cell % SHEET_COLS, y: Math.floor(cell / SHEET_COLS) });

/** Letters for the badge: the ticker itself in a header, its first letter in a list. */
export function badgeText(ticker: string, size: "lg" | "sm"): string {
  const t = ticker.toUpperCase().replace(/[^A-Z0-9.]/g, "");
  return size === "sm" ? (t[0] ?? "?") : t.slice(0, 5).replace(/\.$/, "") || "?";
}

/** "MICROSOFT CORP" is "Microsoft", for alt text: the legal ending off, and EDGAR's capitals set as a name. */
export function plainName(name: string): string {
  const end = /[\s,]+(inc|incorporated|corp|corporation|co|company|ltd|limited|plc|llc|l\.?p|n\.?v|s\.?a|ag|se|\/[a-z]{2,3}\/?)\.?$/i;
  let n = name.trim();
  while (end.test(n)) n = n.replace(end, "");
  n = n.replace(/[\s,&]+$/, "") || name.trim();
  if (n !== n.toUpperCase()) return n;
  return n.replace(/[A-Z][A-Z']*/g, (w, at: number) => (/^(AND|OF|FOR|THE)$/.test(w) ? (at ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase()) : w.length <= 3 ? w : w[0] + w.slice(1).toLowerCase()));
}
