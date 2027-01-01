// When each kind of data was last loaded, read once per build. Server only. Each read has its own
// try/catch: a failure shows "—" for that one and never stops the build.
import { flagshipSql } from "./flagship";
import { INSIDER_LOAD_SOURCES, HOUSE_LOAD_SOURCE, SENATE_FILING_SOURCE, newestInstant, type LoadTimes } from "./lastupdate";

let memo: Promise<LoadTimes> | null = null;
export function getLoadTimes(): Promise<LoadTimes> { return (memo ??= load()); }

async function load(): Promise<LoadTimes> {
  const t: LoadTimes = { insiders: null, house: null, senate: null };
  const sql = flagshipSql();
  if (!sql) return t;
  const read = async (name: string, query: () => Promise<{ at: Date | string | null }[]>): Promise<string | null> => {
    try {
      const [row] = await query();
      return row?.at ? newestInstant([new Date(row.at).toISOString()]) : null;
    } catch (e) {
      console.warn(`[lastupdate] ${name} failed: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };
  const finished = (codes: readonly string[]) => () => sql<{ at: Date | null }[]>`
    select max(r.finished_at) as at from ingest_runs r join sources s on s.id = r.source_id
     where s.code = any(${[...codes]}) and r.status in ('success', 'partial')`;
  t.insiders = await read("insiders", finished(INSIDER_LOAD_SOURCES));
  t.house = await read("house", finished([HOUSE_LOAD_SOURCE]));
  t.senate = await read("senate", () => sql<{ at: Date | null }[]>`select max(created_at) as at from filings where source = ${SENATE_FILING_SOURCE}`);
  return t;
}
