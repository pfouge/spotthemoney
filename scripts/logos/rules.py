"""The decisions of the logo pipeline, with no network in them. Tests: test_logos.py."""
from __future__ import annotations

import html.parser
import io
import ipaddress
import json
import re
import unicodedata
import urllib.parse

PIPELINE_VERSION = 1   # raise it to make every logo again
SIZE = 128             # the stored picture
CELL, GRID = 56, 10    # the small copy on a shared sheet: 100 a sheet
MIN_SIDE = 32          # anything smaller is refused
MAX_RATIO = 4.0        # a longer wordmark cannot be read in the box
MAX_PIXELS = 40_000_000


class Refused(Exception):
    """This picture, or this company, is not used, for the reason given."""


# ---- Names and sites -----------------------------------------------------------------------------
LEGAL = {"inc", "incorporated", "corp", "corporation", "co", "company", "companies", "ltd", "limited", "plc", "llc", "lp", "sa", "nv", "ag",
         "se", "the", "of", "and", "group", "holdings", "holding", "trust", "class", "common", "stock", "new", "de", "international", "global"}


def words(name: str) -> list[str]:
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower().replace("'", "")
    return [w for w in re.split(r"[^a-z0-9]+", s) if w and w not in LEGAL]


SECOND = {"co", "com", "org", "net", "ac", "gov"}


def site_of(host: str) -> str:
    """The registered part of a host name: www.ir.apple.com is apple.com, www.shop.co.uk is shop.co.uk."""
    p = (host or "").lower().strip(".").split(".")
    n = 3 if len(p) > 2 and len(p[-1]) == 2 and p[-2] in SECOND else 2
    return ".".join(p[-n:])


def public_url(url: str) -> bool:
    """http(s), a real host name, no odd port and no address inside a network."""
    try:
        u = urllib.parse.urlsplit(url)
        port = u.port
    except ValueError:
        return False
    host = u.hostname or ""
    if u.scheme not in ("http", "https") or port not in (None, 80, 443) or u.username or "." not in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        return not host.endswith((".local", ".internal", ".localhost"))


def same_company(company: str, tickers: list[str], site: str, title: str) -> bool:
    """Does a site we were sent on to still carry the company's name? (A sold or parked address does not.)"""
    w = words(company)
    label = re.sub(r"[^a-z0-9]", "", site.split(".")[0])
    if not w or not label:
        return False
    joined = "".join(w)
    if len(label) >= 3 and (joined.startswith(label) or label.startswith(w[0]) and len(w[0]) >= 4):
        return True
    if label in {t.lower() for t in tickers} | {"".join(x[0] for x in w)} and len(label) >= 2:
        return True
    return len(w[0]) >= 4 and w[0] in words(title)


STANDARD = re.compile(r"(^|\.)(xbrl\.org|sec\.gov|fasb\.org|w3\.org|ifrs\.org|xbrl\.us)$")


def filing_site(text: str) -> str | None:
    """A company's reports define their own XBRL terms under its web address:
    xmlns:msft="http://www.microsoft.com/20260630". That is the company's own statement of its site."""
    hits = []
    for h in re.findall(r'xmlns:[\w.-]+\s*=\s*["\']https?://([^/"\']+)/\d{4}-?\d{2}-?\d{2}["\']', text):
        if not STANDARD.search(h.lower()) and public_url(f"https://{h}/"):
            hits.append(h.lower())
    return hits[0] if len(set(hits)) == 1 else None


# ---- Icons a page declares -----------------------------------------------------------------------
class _Head(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.title, self.base, self._t = [], "", None, False

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "link":
            self.links.append(a)
        elif tag == "base" and self.base is None:
            self.base = a.get("href")
        elif tag == "title" and not self.title:
            self._t = True

    def handle_endtag(self, tag):
        if tag == "title":
            self._t = False

    def handle_data(self, d):
        if self._t:
            self.title += d


STOCK_ICON = re.compile(r"wp-includes/images/w-logo|parastorage\.com/.*favicon|/pfavico|squarespace.*default|/misc/(favicon|druplicon)|shopify.*default|gravatar\.com|google\.com/s2", re.I)


def side(sizes: str) -> int:
    n = [int(a) for a, b in re.findall(r"(\d+)\s*x\s*(\d+)", sizes.lower()) if a == b]
    return max(n, default=0)


def page_icons(text: str, url: str) -> tuple[str, list[tuple[int, str]], str | None]:
    """(page title, [(declared side, address)], web manifest address), best icon first."""
    p = _Head()
    try:
        p.feed(text)
    except Exception:  # a broken page still gives the links read so far
        pass
    base = urllib.parse.urljoin(url, p.base or "")
    out, webmanifest = [], None
    for a in p.links:
        rel, href = a.get("rel", "").lower().split(), a.get("href", "").strip()
        if not href or href.startswith("data:"):
            continue
        full = urllib.parse.urljoin(base, href)
        if not public_url(full) or STOCK_ICON.search(full):
            continue
        if "manifest" in rel:
            webmanifest = webmanifest or full
        elif any(r.startswith("apple-touch-icon") for r in rel):
            out.append((side(a.get("sizes", "")) or 180, full))
        elif "icon" in rel:
            svg = a.get("type", "") == "image/svg+xml" or urllib.parse.urlsplit(full).path.lower().endswith(".svg")
            out.append((170 if svg else side(a.get("sizes", "")) or 32, full))
    seen: set[str] = set()
    out = [x for x in sorted(out, key=lambda x: -min(x[0], 512)) if not (x[1] in seen or seen.add(x[1]))]
    return re.sub(r"\s+", " ", p.title).strip()[:200], out, webmanifest


def manifest_icons(text: str, url: str) -> list[tuple[int, str]]:
    try:
        icons = json.loads(text).get("icons") or []
    except (ValueError, AttributeError):
        return []
    out = []
    for i in icons if isinstance(icons, list) else []:
        # "maskable" art is padded for Android and "monochrome" has no color: neither is the plain mark.
        if not isinstance(i, dict) or not i.get("src") or not {"any"} & set(str(i.get("purpose") or "any").split()):
            continue
        full = urllib.parse.urljoin(url, str(i["src"]))
        if public_url(full) and not STOCK_ICON.search(full):
            out.append((side(str(i.get("sizes", ""))) or 96, full))
    return sorted(out, key=lambda x: -min(x[0], 512))


# ---- Pictures ------------------------------------------------------------------------------------
def is_svg(data: bytes) -> bool:
    return b"<svg" in data[:4000].lower()


def open_picture(data: bytes):
    """Any accepted format as an sRGB RGBA picture. An SVG is only ever drawn here, never served."""
    from PIL import Image, ImageCms, ImageOps
    if is_svg(data):
        import resvg_py
        text = data.decode("utf-8", "replace")
        if len(text) > 400_000 or re.search(r"<!ENTITY|<script|<foreignObject|<image\b", text, re.I):
            raise Refused("the SVG holds more than drawing")
        try:
            data = bytes(resvg_py.svg_to_bytes(svg_string=text, width=512))
        except Exception as e:
            raise Refused(f"the SVG cannot be drawn: {type(e).__name__}")
    try:
        im = Image.open(io.BytesIO(data), formats=["PNG", "JPEG", "WEBP", "GIF", "ICO"])
        if im.width * im.height > MAX_PIXELS:
            raise Refused("the picture is too large")
        icc = im.info.get("icc_profile")
        im.load()
        im = ImageOps.exif_transpose(im)
        alpha = im.convert("RGBA").getchannel("A")
        if icc and im.mode in ("RGB", "RGBA"):
            try:
                rgb = ImageCms.profileToProfile(im.convert("RGB"), ImageCms.ImageCmsProfile(io.BytesIO(icc)), ImageCms.createProfile("sRGB"), outputMode="RGB")
                im = rgb.convert("RGBA")
                im.putalpha(alpha)
            except ImageCms.PyCMSError:
                pass
        return im.convert("RGBA")
    except Refused:
        raise
    except Exception as e:
        raise Refused(f"not a picture that can be read ({type(e).__name__})")


def _contrast_with_white(rgb):
    import numpy as np
    c = rgb.astype("float32") / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return 1.05 / (c @ np.array([0.2126, 0.7152, 0.0722], "float32") + 0.05)


def normalize(im):
    """The 128 px square: empty border off, the mark centered and whole. Refuses what would not read on white."""
    import numpy as np
    from PIL import Image
    if min(im.size) < MIN_SIDE and max(im.size) < 2 * MIN_SIDE or min(im.size) < 12:
        raise Refused(f"too small ({im.width} x {im.height})")
    a = np.asarray(im)
    alpha = a[:, :, 3]
    clear = float((alpha < 16).mean()) > 0.02
    white = np.asarray(Image.alpha_composite(Image.new("RGBA", im.size, "white"), im))[:, :, :3]
    seen = _contrast_with_white(white) >= 1.35       # what a reader can tell from the white box
    solid = alpha >= 128
    if clear:
        if not solid.any():
            raise Refused("the picture is empty")
        if float((seen & solid).sum() / solid.sum()) < 0.4:
            raise Refused("light on a clear ground: it would not show on white")
    if not seen.any():
        raise Refused("nothing shows on white")
    ys, xs = np.where(seen)
    box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    if clear:                                        # keep light parts of the mark that touch its edge
        ys, xs = np.where(alpha >= 16)
        box = (min(box[0], int(xs.min())), min(box[1], int(ys.min())), max(box[2], int(xs.max()) + 1), max(box[3], int(ys.max()) + 1))
    w, h = box[2] - box[0], box[3] - box[1]
    if max(w, h) < MIN_SIDE:
        raise Refused(f"too small ({w} x {h} without its border)")
    if max(w / h, h / w) > MAX_RATIO:
        raise Refused("too long to read in a small square")
    if float(seen[box[1]:box[3], box[0]:box[2]].mean()) < 0.03:
        raise Refused("almost nothing shows on white")
    part = white[box[1]:box[3], box[0]:box[2]].reshape(-1, 3).astype("float32")
    if float(part.std(axis=0).max()) < 6:
        raise Refused("one flat color, no mark")
    im = im.crop(box)
    k = SIZE / max(w, h)
    size = (max(1, round(w * k)), max(1, round(h * k)))
    # Resize with alpha multiplied in, so a clear pixel's hidden color never bleeds into the edge.
    small = im.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")
    out = Image.new("RGBA", (SIZE, SIZE), (255, 255, 255, 0))
    out.paste(small, ((SIZE - size[0]) // 2, (SIZE - size[1]) // 2))
    return out, {"side": max(w, h), "ratio": max(w / h, h / w)}


def tier(kind: str, facts: dict) -> int:
    """Lower is better: a crisp square icon, then a square mark from Commons, then smaller or wider ones."""
    crisp, square = facts["side"] >= 90, facts["ratio"] <= 1.8
    if kind == "site":
        return 0 if crisp and square else 3 if facts["side"] >= 48 and square else 5
    return 1 if crisp and square else 4


def drop_repeats(logos: dict[str, dict], shared: set[str]) -> dict[str, str]:
    """The same picture on unrelated sites is a site builder's default icon, not a logo."""
    by: dict[str, list[str]] = {}
    for cik, e in logos.items():
        by.setdefault(e["picture"], []).append(cik)
    out = {}
    for ciks in by.values():
        if len({logos[c]["site"] for c in ciks}) > 1:
            out |= {c: f"the same picture as {len(ciks) - 1} other compan{'y' if len(ciks) == 2 else 'ies'}" for c in ciks if c not in shared}
    return out
