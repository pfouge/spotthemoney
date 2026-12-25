# Portraits

Transparent head-and-shoulders cutouts for `/congress/<member>/` and `/insiders/<person>/`. The script writes pictures
to `web/public/portraits/` and one manifest, `web/src/data/portraits.json`; the site reads only those. Anyone without
an entry gets an initials badge of the same size.

**To run it:** GitHub, Actions, `portraits`, Run workflow. It opens a pull request with the pictures and a contact sheet.
Look the sheet over, then merge. A second run skips photos that have not changed.
**By hand:** `pip install -r requirements.txt`, then `python build.py --only bioguide:G000583`. The first run downloads the
matting model (about 1 GB).

## Which photos may be used

| Who | Source | License |
|---|---|---|
| Members | `unitedstates/images`, by Bioguide ID. Not there: the Wikidata person with that exact Bioguide ID | public domain only |
| Insiders in `insiders.json` | The Wikidata person of that name who is tied to a company with one of the listed SEC numbers | public domain, CC0, CC BY, CC BY-SA |

NonCommercial, NoDerivatives, GFDL-only and unknown licenses are refused, and so is a CC photo with no author. Exactly one
person must fit; none or two means initials. Companies, funds and trusts never get a portrait. The license is the one
Commons states: a wrong claim there is not something the script can see, which is one reason a person looks at every run.

## When a portrait is wrong

Add its key to `people` in `overrides.json`, then run the workflow with that key in "only":
`{"skip": "reason"}`, `{"commonsFile": "Name.jpg"}`, or `{"face": [x, y, w, h], "eyes": [x, y]}`.

## Manifest entry

    "cik:0001197649": { "name", "imagePath", "width", "height", "thumbPath", "thumbWidth", "thumbHeight",
      "sourceUrl", "author", "license", "licenseUrl", "via", "attributionText", "attributionRequired", "stamp" }

`stamp` is a hash of the source photo and the pipeline version (raise `PIPELINE_VERSION` in `rules.py` to make all again).
File names carry a hash of the picture, so they are cached for a year.

Tests: `python test_rules.py`, `python test_build.py`, and `npx tsx --test scripts/portraits.test.ts` from the repo root.
