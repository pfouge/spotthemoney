"""test_new_year_index.py — the House Clerk's index for a new year is not there on 1 January.

The Clerk publishes <YEAR>FD.zip once that year's first report is filed. The job reads the year of
today and the year of the window's start; in the first days of January a failed fetch of the new
year's index must not fail the run, while any other failed fetch still must.

Run with `python3 ingest/py/test_new_year_index.py` or pytest.
"""
from __future__ import annotations

import datetime as dt
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "vendor" / "congress_ptr"))

import congress_ptr_job as job  # noqa: E402


class _Filing:
    def __init__(self, doc_id, filing_date):
        self.doc_id, self.filing_date = doc_id, filing_date


class _House:
    """Stands in for the vendored client: 2026 has an index, 2027 answers 404."""

    def __init__(self, missing=(2027,)):
        self.missing, self.asked = set(missing), []

    def download_index(self, year):
        self.asked.append(year)
        if year in self.missing:
            raise RuntimeError(f"HTTP 404 for {year}FD.zip")
        return f"<xml year='{year}'/>"

    def parse_index_xml(self, xml, filing_type="P"):
        year = int(xml.split("'")[1])
        return [_Filing(f"{year}0001", f"{year}-12-30"), _Filing(f"{year}0002", f"{year}-12-31")]


class _FixedDate(dt.date):
    fixed = dt.date(2027, 1, 1)

    @classmethod
    def today(cls):
        return cls.fixed


def _run(today, house, window_days=7):
    real = job.dt.date
    _FixedDate.fixed = today
    job.dt.date = _FixedDate
    try:
        ctx = job.RunContext(source="test")
        return job.house_filings_in_window(house, window_days, ctx), ctx
    finally:
        job.dt.date = real


def test_rule():
    d = dt.date
    assert job.new_year_index_may_be_missing(2027, d(2027, 1, 1), [2026, 2027])
    assert job.new_year_index_may_be_missing(2027, d(2027, 1, 15), [2027])
    assert not job.new_year_index_may_be_missing(2027, d(2027, 1, 16), [2027])
    assert not job.new_year_index_may_be_missing(2026, d(2027, 1, 1), [2026, 2027]), "last year's index must be there"
    assert not job.new_year_index_may_be_missing(2027, d(2027, 6, 1), [2027])


def test_first_of_january_reads_last_year_and_does_not_fail():
    house = _House()
    filings, ctx = _run(dt.date(2027, 1, 1), house)
    assert house.asked == [2026, 2027]
    assert [f.doc_id for f in filings] == ["20260001", "20260002"]
    assert "index_missing_2027" in ctx._extra and "404" in ctx._extra["index_missing_2027"]
    assert ctx._extra["index_ptrs_2026"] == 2


def test_other_missing_indexes_still_fail():
    for today, missing in ((dt.date(2027, 1, 1), (2026,)), (dt.date(2027, 2, 1), (2027,))):
        try:
            _run(today, _House(missing=missing))
        except RuntimeError:
            continue
        raise AssertionError(f"a missing index on {today} (missing {missing}) must fail the run")


def test_a_year_with_an_index_is_read_as_before():
    house = _House(missing=())
    filings, ctx = _run(dt.date(2027, 1, 3), house)
    assert house.asked == [2026, 2027]
    assert len(filings) == 4 and "index_missing_2027" not in ctx._extra  # both years are read (the fake dates every row in late December)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print(f"ok {name}")
