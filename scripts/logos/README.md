# Company logos

Small logos for `/stocks/<ticker>/`, the trade tables of members of Congress, `/stocks/` and the header search. The site
reads only what this folder's script writes; it never links to a picture on another site. A company without an entry
gets a badge with its ticker, of the same size.

**To run it:** GitHub, Actions, `logos`, Run workflow. It opens a pull request with the pictures and a contact sheet.
Look the sheet over (is each mark that company's?), then merge. A second run keeps every logo that has not changed.
**By hand:** `pip install -r requirements.txt`, make `issuers.csv` with `psql "$DATABASE_URL" -f issuers.sql`, then
`python build.py --issuers issuers.csv --only MSFT`.

## Where a logo comes from

`issuers.sql` lists the companies with a stock page: the SEC's 1,000 largest first, then by trades on record. For each one:

1. **Its own website** (Wikidata's official website for that exact SEC number): the touch icon, web app icon or icon the page declares.
2. **Wikimedia Commons** (the small logo or logo of the same Wikidata entry): public domain or CC0 files only.
3. **The web address in its newest annual or quarterly report** (the name of its own XBRL terms), when 1 and 2 gave no crisp square.

Matching is by SEC number, never by a name search. A website that now forwards to another domain is used only if that
domain or its title still carries the company's name.

## What is refused

Under 32 px; light marks on a clear ground, which would not show on white; empty or one-color pictures; anything longer
than 4 to 1; unreadable files; SVGs that hold more than drawing; default icons of site builders (by address, and any picture
that turns up on two unrelated sites). SVGs are drawn to WebP and never served. There is no watermark detector: the
sources are the companies' own sites and Commons, not picture agencies, and the contact sheet is the last check.

## Files, and why not one public file per logo

- `web/src/assets/logos/<SEC number>-<hash>.webp`: 128 x 128. The build writes it into the page header itself.
- `web/public/logos/sheet-<n>-<hash>.webp`: the small copies, 100 a sheet, most important first.
- `web/src/data/logos.json`: the manifest.

Cloudflare's free plan allows 20,000 files in a deploy and the site is at that size. A public file per logo would add about
1,000; the sheets add about ten.

    "0000789019": { "name", "tickers", "order", "logoPath", "format", "width", "height", "updatedAt", "source", "site",
                    "sourceUrl", "picture", "stamp", "sheet", "cell" }

## When a logo is wrong

Add its SEC number to `logos` in `overrides.json`, then run the workflow with its ticker in "only":
`{"skip": "reason"}`, `{"domain": "example.com"}`, `{"icon": "https://..."}`, `{"commonsFile": "Name.svg"}`, or
`{"shared": true}` when two companies really use one mark.

Tests: `python test_logos.py`, and `npx tsx --test scripts/logos.test.ts` from the repo root.
