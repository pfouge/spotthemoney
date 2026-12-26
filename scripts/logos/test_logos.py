"""python scripts/logos/test_logos.py  (needs requirements.txt; no network)"""
import io
import json
import pathlib
import tempfile
import unittest

from PIL import Image, ImageDraw

import build
import rules


def png(im):
    b = io.BytesIO()
    im.save(b, "PNG")
    return b.getvalue()


def mark(size=(180, 180), color=(200, 20, 40, 255), ground=(0, 0, 0, 0), box=(40, 40, 140, 140)):
    im = Image.new("RGBA", size, ground)
    ImageDraw.Draw(im).ellipse(box, fill=color)
    return im


class Pictures(unittest.TestCase):
    def refused(self, im, word):
        with self.assertRaises(rules.Refused) as e:
            rules.normalize(im)
        self.assertIn(word, str(e.exception))

    def test_good(self):
        out, f = rules.normalize(mark())
        self.assertEqual(out.size, (128, 128))
        self.assertEqual(out.getpixel((64, 1))[3] > 100, True, "the clear border is gone")
        self.assertEqual(f["ratio"], 1.0)

    def test_white_border_goes_too(self):
        out, _ = rules.normalize(mark(ground=(255, 255, 255, 255)))
        self.assertLess(out.getpixel((64, 3))[1], 60)

    def test_wide_keeps_its_shape(self):
        out, f = rules.normalize(mark((400, 200), box=(20, 40, 380, 160)))
        self.assertAlmostEqual(f["ratio"], 3.0, 1)
        self.assertEqual(out.getpixel((64, 10))[3], 0)
        self.assertGreater(out.getpixel((64, 64))[3], 250)

    def test_refusals(self):
        self.refused(mark((16, 16), box=(1, 1, 14, 14)), "small")
        self.refused(mark((180, 180), box=(80, 80, 100, 100)), "small")
        self.refused(mark(color=(255, 255, 255, 255)), "light")
        self.refused(mark(color=(250, 250, 245, 255)), "light")
        self.refused(Image.new("RGBA", (180, 180), (0, 0, 0, 0)), "empty")
        self.refused(Image.new("RGBA", (180, 180), (20, 60, 200, 255)), "flat")
        self.refused(Image.new("RGBA", (180, 180), (255, 255, 255, 255)), "nothing")
        self.refused(mark((600, 100), box=(5, 5, 595, 95)), "long")

    def test_white_mark_on_a_color_is_fine(self):
        rules.normalize(mark(color=(255, 255, 255, 255), ground=(20, 60, 200, 255)))

    def test_white_wordmark_with_a_colored_dot_is_not(self):
        im = mark(color=(255, 255, 255, 255))
        ImageDraw.Draw(im).ellipse((60, 60, 80, 80), fill=(220, 0, 0, 255))
        self.refused(im, "light")

    def test_svg(self):
        svg = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#c00"/><rect x="4" y="4" width="2" height="2" fill="#00c"/></svg>'
        self.assertEqual(rules.normalize(rules.open_picture(svg))[0].size, (128, 128))
        for bad in (b"<script>1</script>", b'<image href="http://x.example/a.png"/>', b"<foreignObject/>"):
            with self.assertRaises(rules.Refused):
                rules.open_picture(svg.replace(b"<circle", bad + b"<circle"))

    def test_not_a_picture(self):
        with self.assertRaises(rules.Refused):
            rules.open_picture(b"<html>404</html>")


class Sites(unittest.TestCase):
    def test_site_of(self):
        self.assertEqual(rules.site_of("www.ir.apple.com"), "apple.com")
        self.assertEqual(rules.site_of("www.shop.co.uk"), "shop.co.uk")

    def test_public_url(self):
        for bad in ("http://127.0.0.1/", "http://169.254.169.254/x", "file:///etc/passwd", "http://localhost/", "https://a.internal/", "https://x.example:8080/", "http://[::1]/", "https://u:p@x.example/"):
            self.assertFalse(rules.public_url(bad), bad)
        self.assertTrue(rules.public_url("https://www.apple.com/a.png"))

    def test_same_company(self):
        self.assertTrue(rules.same_company("Meta Platforms, Inc.", ["META"], "meta.com", ""))
        self.assertTrue(rules.same_company("INTERNATIONAL BUSINESS MACHINES CORP", ["IBM"], "ibm.com", ""))
        self.assertTrue(rules.same_company("Old Harbor Corp", ["OHC"], "example.com", "Harbor by Old Harbor") is False)
        self.assertFalse(rules.same_company("Acme Robotics Inc", ["ACMR"], "hugedomains.com", "Domain for sale"))

    def test_filing_site(self):
        std = 'xmlns:us-gaap="http://fasb.org/us-gaap/2026" xmlns:dei="http://xbrl.sec.gov/dei/2026" xmlns:x="http://www.xbrl.org/2003/instance" '
        self.assertEqual(rules.filing_site(std + 'xmlns:msft="http://www.microsoft.com/20260630"'), "www.microsoft.com")
        self.assertIsNone(rules.filing_site(std))

    def test_page_icons(self):
        t, icons, man = rules.page_icons('<title> A  B </title><link rel="icon" href="/f.ico"><link rel="apple-touch-icon" sizes="120x120" href="a120.png"><link rel="apple-touch-icon" sizes="180x180" href="a180.png">'
                                         '<link rel="manifest" href="/m.json"><link rel="icon" href="data:,"><link rel="icon" href="https://s.w.org/wp-includes/images/w-logo-blue.png">', "https://x.example/en/")
        self.assertEqual((t, man), ("A B", "https://x.example/m.json"))
        self.assertEqual([u for _, u in icons], ["https://x.example/en/a180.png", "https://x.example/en/a120.png", "https://x.example/f.ico"])

    def test_manifest_icons(self):
        j = json.dumps({"icons": [{"src": "a.png", "sizes": "192x192"}, {"src": "m.png", "sizes": "512x512", "purpose": "maskable"}, {"src": "b.png", "sizes": "512x512", "purpose": "any maskable"}]})
        self.assertEqual([u for _, u in rules.manifest_icons(j, "https://x.example/m.json")], ["https://x.example/b.png", "https://x.example/a.png"])
        self.assertEqual(rules.manifest_icons("[]", "https://x.example/"), [])

    def test_repeats(self):
        e = lambda p, s: {"picture": p, "site": s}
        r = rules.drop_repeats({"1": e("a", "x.com"), "2": e("a", "y.com"), "3": e("b", "z.com"), "4": e("b", "z.com"), "5": e("c", "w.com")}, set())
        self.assertEqual(set(r), {"1", "2"})


class WholeRun(unittest.TestCase):
    """The network is a dictionary; everything after it is real."""
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        t = pathlib.Path(self.tmp.name)
        self.keep = {k: getattr(build, k) for k in ("IMAGES", "SHEETS", "MANIFEST", "get", "wikidata", "sec_site")}
        build.IMAGES, build.SHEETS, build.MANIFEST = t / "img", t / "sheets", t / "data/logos.json"
        (t / "i.csv").write_text("cik,company,tickers,trades,size_rank\n0000000001,Red Co,RED RED.A,9,1\n0000000002,Blue Inc,BLU,5,2\n0000000003,Gone Corp,GON,1,3\n", "utf-8")
        page = b'<title>x</title><link rel="apple-touch-icon" href="/i.png">'
        self.net = {"https://red.example/": page, "https://red.example/i.png": png(mark()), "https://blue.example/": page,
                    "https://blue.example/i.png": png(mark(color=(20, 40, 220, 255), box=(30, 50, 150, 130))), "https://gone.example/": b"<title>x</title>"}

        def get(url, *a, **k):
            if url not in self.net:
                raise IOError("HTTP 404")
            return url, self.net[url]
        build.get = get
        build.wikidata = lambda xs: {"0000000001": {"sites": ["https://red.example/"]}, "0000000003": {"sites": ["https://gone.example/"]}}
        build.sec_site = lambda cik: "blue.example" if cik == "0000000002" else None
        self.t = t

    def tearDown(self):
        for k, v in self.keep.items():
            setattr(build, k, v)
        self.tmp.cleanup()

    def run_all(self, **kw):
        a = dict(issuers=str(self.t / "i.csv"), only=None, limit=None, shard=None, out=None, force=False) | kw
        build.build(build.argparse.Namespace(**a))
        return json.loads(build.MANIFEST.read_text("utf-8"))

    def test_run(self):
        m = self.run_all()
        self.assertEqual(set(m["logos"]), {"0000000001", "0000000002"})
        e = m["logos"]["0000000001"]
        self.assertEqual((e["tickers"], e["format"], e["sheet"], e["cell"]), (["RED", "RED.A"], "webp", 0, 0))
        self.assertEqual(len(list(build.SHEETS.glob("*.webp"))), 1)
        # A site that is down later costs nothing, and a second run changes nothing.
        before = build.MANIFEST.read_text("utf-8")
        del self.net["https://red.example/"]
        self.run_all()
        self.assertEqual(build.MANIFEST.read_text("utf-8"), before)
        build.sheet(str(self.t / "s.png"))

    def test_parts(self):
        whole = self.run_all()
        for f in (build.MANIFEST, *build.IMAGES.glob("*"), *build.SHEETS.glob("*")):
            f.unlink()
        for i in range(2):
            build.build(build.argparse.Namespace(issuers=str(self.t / "i.csv"), only=None, limit=None, shard=f"{i}/2", out=str(self.t / f"p{i}"), force=False))
        build.merge([str(self.t / "p0"), str(self.t / "p1")])
        self.assertEqual(json.loads(build.MANIFEST.read_text("utf-8")), whole)


if __name__ == "__main__":
    unittest.main()
