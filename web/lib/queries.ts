import { connection } from "next/server";
import { sql } from "./db";

/** Latest finished official run (the one scores and trends are based on). */
export async function latestOfficialRun() {
  await connection();
  const [run] = await sql()`
    select * from runs where official and status = 'done' order by finished_at desc limit 1`;
  return run ?? null;
}

export async function runMetrics(runId: number) {
  return sql()`
    select m.*, coalesce(e.label, '전체') as label, e.channel
    from run_metrics m left join engines e on e.code = m.engine_code
    where m.run_id = ${runId}
    order by (m.engine_code = 'all') desc, e.sort_order`;
}

/** GEO score per official run, oldest first (trend). Reference runs are excluded. */
export async function scoreTrend(limit = 12) {
  const rows = await sql()`
    select r.id, r.finished_at, m.geo_score::float as score, m.mention_rate::float as mention
    from runs r join run_metrics m on m.run_id = r.id and m.engine_code = 'all'
    where r.official and r.status = 'done'
    order by r.finished_at desc limit ${limit}`;
  return [...rows].reverse();
}

export async function brandMetrics(runId: number) {
  return sql()`
    select b.id as brand_id, b.name, b.is_own, m.sov::float as sov, m.mention_rate::float as mention_rate,
           m.avg_position::float as avg_position
    from brand_metrics m join brands b on b.id = m.brand_id
    where m.run_id = ${runId} order by m.sov desc`;
}
