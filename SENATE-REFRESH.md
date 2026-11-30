# Weekly Senate refresh

Senate stock trades on spotthemoney.com are loaded by hand once a week. The Senate's disclosure
site (eFD, efdsearch.senate.gov) blocks automated tools, and this project never disguises a
program as a browser. So a person reads the reports in their own Chrome, saves them as one file,
and adds that file to the repository. It takes about 20 minutes.

**When:** once a week, or whenever GitHub shows an open issue titled **Senate refresh due**. The
Congress page shows how current the data is ("Senate data as of …"). After 14 days the
homepage stops using Congress trades, so don't skip more than a week.

**What you need:** Chrome with the Claude extension (Claude in Chrome), signed in to GitHub with
write access to `pfouge/spotthemoney`.

## 1. Note the start date

Open https://spotthemoney.com/congress/ and find the line **Senate data as of** *date*. Your
start date is that date minus 14 days. The overlap is on purpose: reports already loaded are
skipped.

## 2. Accept the eFD agreement yourself

1. In Chrome, go to https://efdsearch.senate.gov/search/.
2. Read the agreement. It limits how the data may be used: no commercial use except news and
   communications media sharing it with the general public, no credit ratings, no fundraising
   or solicitation. Peter has decided the site fits.
3. Tick the box and click the button to agree. **You** do this, by hand, every time. Never ask
   Claude to tick it for you.

## 3. Have Claude read the reports and save one file

In the same Chrome window, open Claude in Chrome and paste this, with your start date filled in:

> On efdsearch.senate.gov, where I have just accepted the agreement myself, use the site's own
> report search: report type Periodic Transactions, filer type Senator, date from **MM/DD/YYYY**
> to today. Read every result and open each report page in this session, one at a time, about
> 1.5 seconds apart. Don't use any other tool, script or browser. Build one JSON file shaped like
> the export described in ingest/py/senate_import.py of pfouge/spotthemoney:
> `{"exported_at", "source": "efdsearch.senate.gov", "filings": [ {"id", "first", "last",
> "filer", "title", "url", "date_received", "kind", "html"} ]}`, where `id` is the report's
> uuid from its URL, `kind` is "ptr" for an electronic report or "paper" for a scanned one (no
> html), and `html` holds the report page's tables. Download it as export-YYYY-MM-DD.json with
> today's date. Tell me how many reports, senators, electronic and paper reports it holds.

Check that the file arrived in your Downloads folder and that the counts Claude gave look
sensible (a normal week is a handful to a few dozen reports). Zero reports is fine if nobody
filed; still do step 4 so the dates move forward.

## 4. Add the file to the repository

The file goes in **`ingest/data/senate_ptr/`**, named **`export-YYYY-MM-DD.json`** (today's date).
Never rename or edit older export files.

On the GitHub website (easiest):

1. Open https://github.com/pfouge/spotthemoney/tree/main/ingest/data/senate_ptr
2. **Add file → Upload files**, drag in your `export-YYYY-MM-DD.json`.
3. Commit message: `Senate PTRs: export YYYY-MM-DD`. Choose **Commit directly to the main
   branch** and click **Commit changes**. If GitHub only offers a new branch and pull request,
   take that and ask Peter to merge it before step 5.

Or with git, from the project folder:

```
git pull
git add ingest/data/senate_ptr/export-YYYY-MM-DD.json
git commit -m "Senate PTRs: export YYYY-MM-DD"
git push
```

## 5. Run the workflow that loads it

1. Open https://github.com/pfouge/spotthemoney/actions and pick **Ingest — Congressional PTR
   (Python)** on the left.
2. **Run workflow** → branch `main`, leave both boxes as they are → **Run workflow**.
3. Wait for a green check (about 10–15 minutes, including the site deploy at the end).

## 6. Check it worked

1. Reload https://spotthemoney.com/congress/: **Senate data as of** should show a recent date.
2. To close the reminder now rather than next Monday, run **Senate refresh reminder** in Actions
   the same way. It closes the **Senate refresh due** issue once the data is under 8 days old.

If a run turns red, or the date didn't move, don't retry. Send Peter the link to the run.
