#!/usr/bin/env python3
"""Company logos for the stock pages (2026-12-26). README.md in this folder explains it.

  python build.py --issuers issuers.csv                      every company in the list, into the repo
  python build.py --issuers issuers.csv --only MSFT --force  some of them, by ticker or SEC number
  python build.py --issuers issuers.csv --shard 0/8 --out p  one part of the work, for the workflow
  python build.py merge part-0 part-1 ...                    put the parts together in the repo
  python build.py sheet sheet.png                            a contact sheet to look over

Output: web/src/assets/logos/*.webp (128 px), web/public/logos/sheet-*.webp (the small copies, 100 a
sheet) and web/src/data/logos.json. A company with no usable logo is left out and shows its ticker badge.
"""
from __future__ import annotations

import argparse
import csv
import datetime
import hashlib
import importlib.util
import json
import pathlib
import re
import shutil
import sys
import time
import urllib.parse

import rules
from rules import Refused

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parents[1]
IMAGES = REPO / "web/src/assets/logos"
SHEETS = REPO / "web/public/logos"
MANIFEST = REPO / "web/src/data/logos.json"
UA = "spotthemoney.com logos (+https://spotthemoney.com/contact/)"
MAX_BYTES = 3_000_000

# The license rules are the portraits' own.
_spec = importlib.util.spec_from_file_location("portrait_rules", HERE.parent / "portraits/rules.py")
licenses = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(licenses)


# ---- Network -------------------------------------------------------------------------------------
def get(url: str, params: dict | None = None, tries: int = 1, timeout: int = 20, limit: int = MAX_BYTES, cut: bool = False):
    """(final address, bytes). Each redirect is checked, and reading stops at `limit` bytes."""
    import requests
    for i in range(tries):
        try:
            u, p = url, params
            for _ in range(8):
                if not rules.public_url(u):
                    raise Refused(f"address not allowed: {u[:120]}")
                with requests.get(u, params=p, headers={"User-Agent": UA, "Accept": "*/*"}, timeout=timeout, stream=True, allow_redirects=False) as r:
                    if r.is_redirect:
                        u, p = urllib.parse.urljoin(r.url, r.headers["location"]), None
                        continue
                    if r.status_code != 200:
                        raise IOError(f"HTTP {r.status_code}")
                    data, end = b"", time.monotonic() + 45
                    for chunk in r.iter_content(65536):
                        data += chunk
                        if len(data) > limit:
                            if cut:
                                return r.url, data[:limit]
                            raise Refused("the file is too large")
                        if time.monotonic() > end:
                            raise IOError("too slow")
                    return r.url, data
            raise IOError("too many redirects")
        except (IOError, requests.RequestException):
            if i == tries - 1:
                raise
            time.sleep(5 * 3 ** i)


def sparql(query: str) -> list[dict]:
    time.sleep(1)
    _, data = get("https://query.wikidata.org/sparql", {"query": query, "format": "json"}, tries=4, timeout=90, limit=30_000_000)
    return [{k: v["value"] for k, v in b.items()} for b in json.loads(data)["results"]["bindings"]]


def wikidata(issuers: list[dict]) -> dict[str, dict]:
    """By SEC number (P5531): the official website, the small logo or icon, and the logo."""
    out: dict[str, dict] = {}
    for i in range(0, len(issuers), 120):
        part = issuers[i:i + 120]
        values = " ".join(f'"{c["cik"]}" "{c["cik"].lstrip("0")}"' for c in part)
        rows = sparql(f"""SELECT ?cik ?co ?name ?site ?icon ?logo WHERE {{ VALUES ?cik {{ {values} }} ?co wdt:P5531 ?cik .
          OPTIONAL {{ ?co rdfs:label ?name FILTER(LANG(?name) = "en") }} OPTIONAL {{ ?co wdt:P856 ?site }}
          OPTIONAL {{ ?co wdt:P8972 ?icon }} OPTIONAL {{ ?co wdt:P154 ?logo }} }}""")
        items: dict[str, dict[str, dict]] = {}
        for x in rows:
            e = items.setdefault(x["cik"].zfill(10), {}).setdefault(x["co"], {"name": x.get("name", ""), "sites": [], "icons": [], "logos": []})
            for k, f in (("sites", "site"), ("icons", "icon"), ("logos", "logo")):
                if x.get(f) and x[f] not in e[k]:
                    e[k].append(x[f])
        for c in part:
            found = list(items.get(c["cik"], {}).values())
            if len(found) > 1:  # a parent and a subsidiary can both carry the number: the name decides
                want = set(rules.words(c["company"]))
                found = [e for e in found if set(rules.words(e["name"])) == want]
            if len(found) == 1:
                out[c["cik"]] = found[0]
    return out


def sec_site(cik: str) -> str | None:
    """The web address in the company's newest annual or quarterly report."""
    time.sleep(2.2)  # eight parts run at once; the SEC allows ten requests a second in all
    _, data = get(f"https://data.sec.gov/submissions/CIK{cik}.json", tries=2, limit=20_000_000)
    j = json.loads(data)
    r = j["filings"]["recent"]
    for form, acc, doc in zip(r["form"], r["accessionNumber"], r["primaryDocument"]):
        if form in ("10-K", "10-Q", "20-F", "40-F") and doc.endswith((".htm", ".html")):
            time.sleep(1)
            _, page = get(f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{acc.replace('-', '')}/{doc}", tries=2, limit=200_000, cut=True)
            return rules.filing_site(page.decode("utf-8", "replace"))
    return None


def commons_file(title: str) -> tuple[bytes, str]:
    """A public-domain or CC0 file from Commons: a plain logo there needs no credit line."""
    title = title.removeprefix("File:").replace("_", " ")
    _, data = get("https://commons.wikimedia.org/w/api.php", {
        "action": "query", "format": "json", "formatversion": 2, "titles": f"File:{title}", "prop": "imageinfo",
        "iiprop": "url|extmetadata", "iiurlwidth": 512}, tries=3)
    info = (json.loads(data)["query"]["pages"][0].get("imageinfo") or [None])[0]
    if not info:
        raise Refused("no such file on Commons")
    m = {k: str(v.get("value", "")) for k, v in info["extmetadata"].items()}
    if licenses.license_kind(m.get("License"), m.get("LicenseShortName")) not in ("pd", "cc0"):
        raise Refused(f"license not used here: {licenses.plain(m.get('LicenseShortName')) or 'none stated'}")
    time.sleep(0.5)
    return get(info.get("thumburl") or info["url"], tries=3)[1], info["descriptionurl"]


# ---- One company ---------------------------------------------------------------------------------
def site_icons(company: dict, site: str) -> tuple[str, list[str]]:
    """(the site it ended on, icon addresses, best first)"""
    url = site if "://" in site else f"https://{site}/"
    start = rules.site_of(urllib.parse.urlsplit(url).hostname or "")
    end_url, data = get(url, limit=1_500_000, cut=True)
    end = rules.site_of(urllib.parse.urlsplit(end_url).hostname or "")
    title, icons, webmanifest = rules.page_icons(data.decode("utf-8", "replace"), end_url)
    if end != start and not rules.same_company(company["company"], company["tickers"], end, title):
        raise Refused(f"{start} now opens {end}, which does not carry the company's name")
    if webmanifest:
        try:
            icons += rules.manifest_icons(get(webmanifest, limit=200_000)[1].decode("utf-8", "replace"), webmanifest)
        except (Refused, IOError):
            pass
    icons.sort(key=lambda x: -min(x[0], 512))
    urls = [u for _, u in icons[:5]]
    for path in ("/apple-touch-icon.png", "/favicon.ico"):
        u = urllib.parse.urljoin(end_url, path)
        if u not in urls:
            urls.append(u)
    return end, urls


def candidates(c: dict, over: dict, wd: dict):
    """Yields (kind, site, source page, bytes) in the order they are worth trying; notes go to c['notes']."""
    def note(e, what):
        c["notes"].append(f"{what}: {e if isinstance(e, Refused) else type(e).__name__ + ' ' + str(e)[:80]}")
    if over.get("icon"):
        yield "site", rules.site_of(urllib.parse.urlsplit(over["icon"]).hostname or ""), over["icon"], get(over["icon"], tries=2)[1]
        return
    if over.get("commonsFile"):
        data, page = commons_file(over["commonsFile"])
        yield "commons", "commons", page, data
        return
    tried = set()
    def from_site(site):
        host = rules.site_of(urllib.parse.urlsplit(site if "://" in site else f"https://{site}/").hostname or "")
        if not host or host in tried:
            return
        tried.add(host)
        try:
            end, urls = site_icons(c, site)
        except Exception as e:
            note(e, host)
            return
        for u in urls:
            try:
                yield "site", end, u, get(u)[1]
            except Exception as e:
                note(e, u[:100])
    if over.get("domain"):
        yield from from_site(over["domain"])
    else:
        for s in wd.get("sites", [])[:2]:
            yield from from_site(s)
    for f in (wd.get("icons", []) + wd.get("logos", []))[:4]:
        try:
            data, page = commons_file(urllib.parse.unquote(f.rsplit("/", 1)[-1]))
            yield "commons", "commons:" + page, page, data
        except Exception as e:
            note(e, "commons")
    if not over.get("domain"):
        try:
            s = sec_site(c["cik"])
        except Exception as e:
            note(e, "sec.gov")
            s = None
        if s:
            yield from from_site(s)


def make(c: dict, over: dict, wd: dict, old: dict | None, images: pathlib.Path, force: bool, today: str) -> dict:
    if over.get("skip"):
        raise Refused(f"skipped by hand: {over['skip']}")
    best = None
    c["notes"] = []
    for kind, site, source, data in candidates(c, over, wd):
        try:
            im, facts = rules.normalize(rules.open_picture(data))
        except Refused as e:
            c["notes"].append(f"{source[:100]}: {e}")
            continue
        t = rules.tier(kind, facts)
        if best is None or t < best[0]:
            best = (t, kind, site, source, data, im)
        if t == 0:
            break
    if not best:
        raise Refused("; ".join(c["notes"][:4]) or "no website or Commons logo on file")
    _, kind, site, source, data, im = best
    stamp = hashlib.sha1(data + bytes([rules.PIPELINE_VERSION])).hexdigest()
    entry = {"name": c["company"], "tickers": c["tickers"], "order": c["order"]}
    if old and not force and old["stamp"] == stamp:
        return {**old, **entry}
    images.mkdir(parents=True, exist_ok=True)
    picture = hashlib.sha1(im.tobytes()).hexdigest()
    name = f"{c['cik']}-{picture[:8]}.webp"
    im.save(images / name, "WEBP", quality=90, alpha_quality=95, method=6)
    return {**entry, "logoPath": f"/src/assets/logos/{name}", "format": "webp", "width": rules.SIZE, "height": rules.SIZE,
            "updatedAt": today, "source": kind, "site": site, "sourceUrl": source, "picture": picture, "stamp": stamp}


# ---- Manifest and sheets -------------------------------------------------------------------------
def read_manifest() -> dict:
    return json.loads(MANIFEST.read_text("utf-8")) if MANIFEST.exists() else {"version": 1, "sheets": [], "logos": {}}


def write_all(logos: dict) -> None:
    """The small copies on shared sheets (most traded first), the manifest, and nothing left over."""
    from PIL import Image
    for d in (IMAGES, SHEETS, MANIFEST.parent):
        d.mkdir(parents=True, exist_ok=True)
    order = sorted(logos, key=lambda k: (logos[k]["order"], k))
    per, cell, sheets = rules.GRID ** 2, rules.CELL, []
    for n in range(0, len(order), per):
        im = Image.new("RGBA", (rules.GRID * cell,) * 2, (255, 255, 255, 0))
        for i, k in enumerate(order[n:n + per]):
            pic = Image.open(IMAGES / pathlib.PurePosixPath(logos[k]["logoPath"]).name).convert("RGBa").resize((cell - 4,) * 2, Image.LANCZOS).convert("RGBA")
            im.paste(pic, (i % rules.GRID * cell + 2, i // rules.GRID * cell + 2))
            logos[k] = {**logos[k], "sheet": n // per, "cell": i}
        name = f"sheet-{n // per}-{hashlib.sha1(im.tobytes()).hexdigest()[:8]}.webp"
        im.save(SHEETS / name, "WEBP", quality=88, alpha_quality=92, method=6)
        sheets.append(f"/logos/{name}")
    body = ",\n".join(f"  {json.dumps(k)}: {json.dumps(logos[k], ensure_ascii=False)}" for k in sorted(logos))
    MANIFEST.write_text(f'{{ "version": 1, "sheets": {json.dumps(sheets)}, "logos": {{\n{body}{chr(10) if body else ""}}} }}\n', "utf-8")
    for d, want in ((IMAGES, {pathlib.PurePosixPath(e["logoPath"]).name for e in logos.values()}), (SHEETS, {s.rsplit("/", 1)[-1] for s in sheets})):
        have = {f.name for f in d.glob("*.webp")}
        if want - have:
            sys.exit(f"missing image files: {sorted(want - have)[:5]}")
        for f in have - want:
            (d / f).unlink()


def overrides() -> dict:
    return json.loads((HERE / "overrides.json").read_text("utf-8"))["logos"]


def apply(done: dict, report: list[dict]) -> None:
    failed = sum(r["status"] == "failed" for r in report)
    if failed > max(5, len(report) * 0.2):
        summary(report, 0)
        sys.exit("too many failures: nothing was changed")
    logos = {**read_manifest()["logos"], **done}
    for r in report:
        if r["status"] == "refused" and r.get("firm"):  # skipped by hand comes off; a site that is down today does not
            logos.pop(r["cik"], None)
    over = overrides()
    for cik, why in rules.drop_repeats(logos, {k for k, v in over.items() if v.get("shared")}).items():
        e = logos.pop(cik)
        report.append({"cik": cik, "name": e["name"], "status": "refused", "why": why})
    write_all(logos)
    summary(report, len(logos))


def summary(report: list[dict], total: int) -> None:
    n = {s: sum(r["status"] == s for r in report) for s in ("made", "kept", "refused", "failed")}
    print(f"\nlogos: {n['made']} made, {n['kept']} unchanged, {n['refused']} without a logo, {n['failed']} failed; {total} in the manifest")
    for r in report:
        if r["status"] in ("refused", "failed"):
            print(f"- {r['cik']} {r['name']}: {re.sub(r'[`<>|@]', ' ', r['why'])[:300]}")


def read_issuers(path: str) -> list[dict]:
    with open(path, encoding="utf-8", newline="") as f:
        return [{"cik": r["cik"], "company": r["company"], "tickers": r["tickers"].split(), "order": i} for i, r in enumerate(csv.DictReader(f))]


def build(a) -> int:
    over, old = overrides(), read_manifest()["logos"]
    issuers = read_issuers(a.issuers)
    if a.only:
        only = {x.strip().upper() for x in a.only.split(",") if x.strip()}
        issuers = [c for c in issuers if only & {c["cik"], *c["tickers"]}]
        if missing := only - {x for c in issuers for x in (c["cik"], *c["tickers"])}:
            sys.exit(f"not on the list: {sorted(missing)}")
    if a.limit:
        issuers = issuers[:a.limit]
    if a.shard:
        i, n = map(int, a.shard.split("/"))
        issuers = issuers[i::n]
    images = pathlib.Path(a.out) / "images" if a.out else IMAGES
    today = datetime.date.today().isoformat()
    wd = wikidata(issuers)
    done, report = {}, []
    for c in issuers:
        k, firm = c["cik"], False
        try:
            done[k] = make(c, over.get(k, {}), wd.get(k, {}), old.get(k), images, a.force, today)
            status, why = ("kept" if old.get(k, {}).get("logoPath") == done[k]["logoPath"] else "made"), ""
        except Refused as e:
            status, why, firm = "refused", str(e), bool(over.get(k, {}).get("skip"))
        except Exception as e:  # one odd site must not cost the other companies
            status, why = "failed", f"{type(e).__name__}: {e}"
        report.append({"cik": k, "name": c["company"], "status": status, "why": why, "firm": firm})
        print(f"{status:8} {k} {' '.join(c['tickers'])} {c['company']}{': ' + why if why else ' <- ' + done[k]['sourceUrl']}", flush=True)
    if a.out:
        out = pathlib.Path(a.out)
        out.mkdir(parents=True, exist_ok=True)
        (out / "part.json").write_text(json.dumps({"logos": done, "report": report}, ensure_ascii=False), "utf-8")
        return 0
    apply(done, report)
    return 0


def merge(parts: list[str]) -> None:
    done, report = {}, []
    IMAGES.mkdir(parents=True, exist_ok=True)
    for d in map(pathlib.Path, parts):
        j = json.loads((d / "part.json").read_text("utf-8"))
        done |= j["logos"]
        report += j["report"]
        for f in (d / "images").glob("*.webp"):
            shutil.copy(f, IMAGES / f.name)
    apply(done, report)


def sheet(path: str) -> None:
    """Every logo in the page's own white box, with its ticker, name and site, to find wrong ones."""
    from PIL import Image, ImageDraw
    logos = sorted(read_manifest()["logos"].values(), key=lambda e: e["order"])
    w, h, cols = 150, 116, 12
    im = Image.new("RGB", (w * cols, h * max(1, -(-len(logos) // cols))), "#F4F5F7")
    d = ImageDraw.Draw(im)
    for i, e in enumerate(logos):
        x, y = i % cols * w, i // cols * h
        d.rounded_rectangle((x + 41, y + 4, x + 109, y + 72), 14, fill="white", outline="#E6E9EE")
        pic = Image.open(IMAGES / pathlib.PurePosixPath(e["logoPath"]).name).convert("RGBA").resize((52, 52), Image.LANCZOS)
        im.paste(pic, (x + 49, y + 12), pic)
        for j, t in enumerate((" ".join(e["tickers"]), e["name"], e["site"].split(":")[0])):
            d.text((x + 4, y + 75 + 12 * j), t.encode("latin-1", "replace").decode("latin-1")[:23], fill="#14171A" if j == 0 else "#59616B")
    im.save(path)
    print(f"{len(logos)} logos in {path}")


def main() -> int:
    if len(sys.argv) > 2 and sys.argv[1] == "merge":
        merge(sys.argv[2:])
        return 0
    if len(sys.argv) > 2 and sys.argv[1] == "sheet":
        sheet(sys.argv[2])
        return 0
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--issuers", required=True, help="the CSV that issuers.sql writes")
    ap.add_argument("--only", help="tickers or SEC numbers, comma-separated")
    ap.add_argument("--limit", type=int, help="only the first N of the list (most important first)")
    ap.add_argument("--shard", help="i/n")
    ap.add_argument("--out", help="write a part here instead of into the repo")
    ap.add_argument("--force", action="store_true", help="make again even when the picture has not changed")
    return build(ap.parse_args())


if __name__ == "__main__":
    sys.exit(main())
