"""Portrait rules that need no network and no image library, so test_rules.py can check them offline:
which licenses may be used, the credit line, who a Wikidata person is, and where to crop.
"""
from __future__ import annotations

import html
import re
import unicodedata

CANVAS = 400          # profile header image, square
THUMB = 96            # list avatar, square
PIPELINE_VERSION = 2  # raise it when the output changes, so every portrait is made again (not when only refusals change)

# ---- Licenses ----------------------------------------------------------------------------------
# Only these. NonCommercial and NoDerivatives never match: the site carries ads, and a cutout is a
# changed version of the photo. GFDL-only, "attribution" and unknown templates are refused too.
_CC = re.compile(r"^cc[ -]by(-sa)?[ -](\d\.\d)(?:[ -][a-z]{2,3})?$")


def license_kind(code: str | None, short: str | None = None) -> str | None:
    """'pd', 'cc0', 'by', 'by-sa', or None when the license may not be used."""
    for raw in (code, short):
        s = (raw or "").strip().lower()
        if not s:
            continue
        if "nc" in re.split(r"[ -]", s) or "nd" in re.split(r"[ -]", s):
            return None
        if s in ("cc0", "cc-zero", "cc0 1.0"):
            return "cc0"
        if s == "pd" or s.startswith("pd-") or s.startswith("public domain"):
            return "pd"
        m = _CC.match(s)
        if m:
            return "by-sa" if m.group(1) else "by"
    return None


def plain(text: str | None) -> str:
    """Commons returns HTML in the author field: tags out, entities read, white space collapsed."""
    t = re.sub(r"<(script|style)\b.*?</\1>", " ", text or "", flags=re.S | re.I)
    t = html.unescape(re.sub(r"<[^>]+>", " ", t))
    t = "".join(c for c in t if unicodedata.category(c)[0] != "C" or c in "\n\t ")
    return re.sub(r"\s+", " ", t).strip()


def attribution(author: str, license_name: str, kind: str, host: str) -> tuple[str, bool]:
    """The credit line and whether the license requires it. A cutout is a changed version, and
    CC BY and BY-SA ask that changes be stated; a BY-SA cutout is itself under the same license."""
    required = kind in ("by", "by-sa")
    text = f"Photo: {author}, {license_name} via {host}."
    if required:
        text += " Background removed and cropped."
    if kind == "by-sa":
        text += " This version is under the same license."
    return text, required


# ---- Identity ----------------------------------------------------------------------------------
def norm_name(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def pick_person(name: str, candidates: list[dict]) -> tuple[dict | None, str]:
    """candidates: people Wikidata ties to the company that carries the filer's company CIK
    ({qid, names, human}). Exactly one must bear the configured name; anything else is a no."""
    want = norm_name(name)
    hits = {c["qid"]: c for c in candidates if c.get("human") and want in {norm_name(n) for n in c["names"]}}
    if len(hits) == 1:
        return next(iter(hits.values())), "one person of that name is tied to the company"
    if not hits:
        return None, "nobody of that name is tied to the company in Wikidata"
    return None, f"{len(hits)} people of that name are tied to the company"


# ---- Crop --------------------------------------------------------------------------------------
EYE_Y = 0.42        # eye line, share of the canvas from the top
EYE_Y_LOW = 0.60    # the lowest the eye line may go, when a large head needs the room above it
CHIN_MAX = 0.985    # the chin stays inside the square
SHRUNK_HEAD = 0.88  # hair to chin, share of the canvas, for a head too large for the rule above
MAX_SHRINK = 1.4    # a shrunk square is at most this many times the photo's width
HEADROOM = 0.03     # clear space over the hair
FACE_H = 0.40       # detected face box (hairline to chin), share of the canvas height
OFF_CENTER = 0.10   # how far the face may sit from the middle when the source is cut at the shoulders
MAX_UPSCALE = 2.3   # source pixels may be enlarged at most this much (the page shows 400 px at 128)


def crop_box(size: tuple[int, int], face: tuple[float, float, float, float], eyes: tuple[float, float],
             touches: dict[str, bool], head_top: float) -> tuple[tuple[float, float, float, float] | None, str]:
    """The square of the source to show, as (left, top, right, bottom) in source pixels.

    face = x, y, w, h of the face; eyes = the point between the eyes; touches = which edges of the source
    the cutout runs into; head_top = the first row of the cutout. A cut made by the source's edge must not
    show: the square's bottom is on or above the source's bottom, and a side the figure runs into is on or
    outside the square's side. Official portraits are cut at both shoulders, so there the square is at most
    the photo's width: the head comes out larger, the face may sit a little off centre, and the eye line
    goes down as far as the hair needs. Only a head that still does not fit is refused.
    """
    w, h = size
    ex, ey = eyes
    if touches.get("top"):
        return None, "the top of the head is cut off in the source"
    near = 0.5 - OFF_CENTER
    side = min(face[3] / FACE_H, (h - ey) / (1 - EYE_Y))
    if touches.get("left"):
        side = min(side, ex / near)
    if touches.get("right"):
        side = min(side, (w - ex) / near)
    if touches.get("left") and touches.get("right"):
        side = min(side, w)
    if side <= 0:
        return None, "the face is not inside the source"
    eye_y = max(EYE_Y, (ey - head_top) / side + HEADROOM)
    if eye_y > 0.5:  # a very large head: give up most of the headroom to keep the chin
        eye_y = max(0.5, eye_y - HEADROOM + 0.01)
    chin = eye_y + (face[1] + face[3] - ey) / side
    if eye_y > EYE_Y_LOW or chin > CHIN_MAX:
        # Show it smaller. The square is then wider than the photo, so the caller rounds the cut shoulders ("shrunk").
        small = (face[1] + face[3] - head_top) / SHRUNK_HEAD
        top = head_top - HEADROOM * small
        if small <= MAX_SHRINK * w and top + small <= h and CANVAS / small <= MAX_UPSCALE:
            left = min(max(ex - small / 2, w - small), 0.0) if small > w else min(max(ex - small / 2, 0.0), w - small)
            return (left, top, left + small, top + small), "shrunk"
        return None, f"the head does not fit a head-and-shoulders crop (face {face[3] / side:.2f}, eye line {eye_y:.2f}, chin {chin:.2f}, face at {ex / w:.2f} of the width)"
    if CANVAS / side > MAX_UPSCALE:
        return None, f"the source is too small ({side:.0f} px for the crop)"
    left = ex - side / 2
    if touches.get("right"):
        left = min(left, w - side)
    if touches.get("left"):
        left = max(left, 0.0)
    top = ey - side * eye_y
    return (left, top, left + side, top + side), "ok"
