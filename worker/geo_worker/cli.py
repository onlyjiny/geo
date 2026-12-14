import argparse
import logging

from . import config, db, runner, schedule, settings


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    ap = argparse.ArgumentParser(prog="geo-worker")
    sub = ap.add_subparsers(dest="cmd", required=True)
    i = sub.add_parser("init-db", help="create tables and load demo seed data")
    i.add_argument("--no-seed", action="store_true")
    sub.add_parser("sync-engines", help="enable engines that have credentials")
    sub.add_parser("tick", help="start the schedules that are due (run hourly by GitHub Actions)")
    r = sub.add_parser("run", help="process a queued run, or create and process one")
    r.add_argument("--run-id", type=int, help="process this queued run (created by the web app)")
    r.add_argument("--scheduled", action="store_true", help="create an official scheduled run of the core set")
    r.add_argument("--scope", choices=["core", "explore"], default="core", help="for a new manual run")
    r.add_argument("--by", default="cli")
    args = ap.parse_args()

    if args.cmd == "init-db":
        db.init_db(seed=not args.no_seed)

    with db.conn() as c:  # admin-site settings (API keys, mode) override the environment
        settings.apply_from_db(c)

    if args.cmd == "init-db":
        with db.conn() as c:
            print("enabled engines:", runner.sync_engines(c) or "none (set API keys or MOCK_MODE=1)")
        print("database ready")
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


if __name__ == "__main__":
    main()
