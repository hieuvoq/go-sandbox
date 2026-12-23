#!/usr/bin/env python3
"""Consistent, private SQLite snapshots (including committed WAL pages)."""
import argparse
import contextlib
import os
from pathlib import Path
import sqlite3
import tempfile
import time
from datetime import datetime, timezone

TABLES = {"drafts", "runs", "reviews", "ratings", "review_schedule"}


def connect(path):
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=10)


def check(db):
    tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if not TABLES <= tables or db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
        raise ValueError("Invalid Go Sandbox progress database")


def snapshot(db, folder):
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ")
    dest = folder / f"progress-{stamp}.sqlite"
    with tempfile.NamedTemporaryFile(dir=folder, delete=False) as tmp:
        path = Path(tmp.name)
    try:
        with contextlib.closing(sqlite3.connect(path)) as out:
            db.backup(out)
            out.execute("PRAGMA journal_mode=DELETE")
            check(out)
        path.replace(dest)
    finally:
        path.unlink(missing_ok=True)
    print(dest, flush=True)
    return dest


def restore(source, target, folder):
    # Run with the app stopped. SQLite handles WAL and rolls back on failure.
    if source.resolve() == target.resolve():
        raise ValueError("Choose a different source database")
    with contextlib.closing(connect(source)) as src:
        check(src)
        if target.exists():
            with contextlib.closing(connect(target)) as old:
                snapshot(old, folder / "before-restore")
        target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with contextlib.closing(sqlite3.connect(target)) as out:
            src.backup(out)
            check(out)


def watch(db, folder):
    version = None
    while True:
        try:
            current = db.execute("PRAGMA data_version").fetchone()[0]
            if current != version:
                snapshot(db, folder)
                version = current
                for old in sorted(folder.glob("progress-????????T??????.??????Z.sqlite"))[:-24]:
                    old.unlink(missing_ok=True)
        except (sqlite3.Error, OSError, ValueError) as err:
            print(f"Backup failed: {err}", flush=True)
        time.sleep(300)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["backup", "watch", "restore", "check"])
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", nargs="?", type=Path)
    args = parser.parse_args()
    if args.action != "check" and not args.destination:
        parser.error("Provide a backup directory or a restore target")
    if args.action == "restore":
        restore(args.source, args.destination, args.destination.parent / "backups")
    else:
        with contextlib.closing(connect(args.source)) as db:
            check(db)
            if args.action == "backup":
                snapshot(db, args.destination)
            elif args.action == "watch":
                watch(db, args.destination)
