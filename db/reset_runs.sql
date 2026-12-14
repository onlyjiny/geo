-- Delete every collection run and what it produced, keeping prompts, brands, engines,
-- schedules, settings and the rest of the audit log. Used once to clear test runs before
-- real collection starts. Cannot be undone.
--
-- 1) Preview: run this first and check the counts.
select 'runs' as what, count(*) from runs
union all select 'responses', count(*) from responses
union all select 'analyses', count(*) from analyses
union all select 'run_metrics', count(*) from run_metrics
union all select 'brand_metrics', count(*) from brand_metrics
union all select 'audit_log (run.*, schedule.start)', count(*) from audit_log
  where action like 'run.%' or action = 'schedule.start';

-- 2) Delete (one transaction). Run numbers start again from #1.
begin;
truncate runs restart identity cascade;  -- also empties responses, analyses, run_metrics, brand_metrics
alter sequence responses_id_seq restart with 1;
delete from audit_log where action like 'run.%' or action = 'schedule.start';
update schedules set last_run_at = null, last_run_id = null;
commit;
