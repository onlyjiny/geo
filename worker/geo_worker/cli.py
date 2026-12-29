import argparse
import logging

from . import config, db, runner, schedule, score, settings, site_audit


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # its INFO lines print full URLs, API keys included
    ap = argparse.ArgumentParser(prog="geo-worker")
    sub = ap.add_subparsers(dest="cmd", required=True)
    i = sub.add_parser("init-db", help="create tables and load demo seed data")
    i.add_argument("--no-seed", action="store_true")
    sub.add_parser("sync-engines", help="enable engines that have credentials")
    sub.add_parser("rescore", help="recompute the stored metrics of every finished run with the current rules")
    sub.add_parser("tick", help="start the schedules that are due (run hourly by GitHub Actions)")
    r = sub.add_parser("run", help="process a queued run, or create and process one")
    r.add_argument("--run-id", type=int, help="process this queued run (created by the web app)")
    r.add_argument("--scheduled", action="store_true", help="create an official scheduled run of the core set")
    r.add_argument("--scope", choices=["core", "explore"], default="core", help="for a new manual run")
    r.add_argument("--by", default="cli")
    a = sub.add_parser("audit", help="site AI-readiness audit of the own brand's domain")
    a.add_argument("--audit-id", type=int, help="process this queued audit (created by the web app)")
    a.add_argument("--if-older-than", type=int, metavar="DAYS", help="only when the last audit is older than this")
    a.add_argument("--site", help="audit this URL instead of the own brand's first domain")
    a.add_argument("--by", default="cli")
    args = ap.parse_args()

    if args.cmd == "init-db":
        db.init_db(seed=not args.no_seed)

    with db.conn() as c:  # admin-site settings (API keys, mode) override the environment
        settings.apply_from_db(c)

    if args.cmd == "init-db":
        with db.conn() as c:
            print("enabled engines:", runner.sync_engines(c) or "none (set API keys or MOCK_MODE=1)")
            # Scoring rule changes: rescore stored history once per rule version.
            # v0.11 brand questions count only for perception; v0.12 coverage counts engines, not channels.
            rule = "engine_coverage_v0_12"
            if not c.execute("select 1 from schema_migrations where name = %s", (rule,)).fetchone():
                print("rescored runs:", score.rescore_all(c))
                c.execute("insert into schema_migrations (name) values (%s)", (rule,))
        print("database ready")
    elif args.cmd == "rescore":
        with db.conn() as c:
            print("rescored runs:", score.rescore_all(c))
    elif args.cmd == "sync-engines":
        with db.conn() as c:
            print(runner.sync_engines(c))
    elif args.cmd == "tick":
        with db.conn() as c:
            runner.sync_engines(c)
            print("started runs:", schedule.tick(c) or "none")
    elif args.cmd == "run":
        run_id = args.run_id
        if not run_id:
            with db.conn() as c:
                if args.scheduled:
                    run_id = runner.create_run(c, "scheduled", "core", True, "schedule")
                else:
                    run_id = runner.create_run(c, "manual", args.scope, args.scope == "core", args.by)
        print(f"processing run #{run_id} (mock={config.MOCK_MODE})")
        runner.process(run_id)
    elif args.cmd == "audit":
        with db.conn() as c:
            c.execute("""update audits set status = 'failed', error = 'timed out', finished_at = now()
                         where status in ('queued', 'running') and created_at < now() - interval '1 hour'""")
            audit_id = args.audit_id
            if not audit_id:
                if args.if_older_than is not None and not site_audit.due(c, args.if_older_than):
                    print("site audit is recent; skipped")
                    return
                audit_id = site_audit.create(c, args.by)
            print(f"site audit #{audit_id}")
            site_audit.process(c, audit_id, args.site)


if __name__ == "__main__":
    main()
