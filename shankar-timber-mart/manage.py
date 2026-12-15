#!/usr/bin/env python3
"""Management commands for Shankar Timber Mart.

  python manage.py run                 # start the app (Waitress if installed, else Flask server)
  python manage.py init                # create database, catalogue and admin account
  python manage.py demo                # load SAMPLE prices + demo employee/customers/estimates (testing only)
  python manage.py create-user USERNAME "Full Name" [--admin]
  python manage.py reset-password USERNAME
  python manage.py backup [PATH]
"""
import argparse
import getpass
import os
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# Windows consoles often default to cp1252, which can't print characters like "→".
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

from app import create_app  # noqa: E402
from app.auth import hash_password, validate_password  # noqa: E402
from app.db import connect  # noqa: E402
from app.util import ApiError, now, now_str  # noqa: E402


def _code_stamp():
    """Newest change time of the app's own code (Python files and the database layout)."""
    base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app")
    stamp = 0.0
    for folder, dirs, files in os.walk(base):
        dirs[:] = [d for d in dirs if d not in ("static", "__pycache__")]
        for f in files:
            if f.endswith((".py", ".sql")):
                try:
                    stamp = max(stamp, os.path.getmtime(os.path.join(folder, f)))
                except OSError:
                    pass
    return stamp


def _run_watched(args):
    """Run the server in a child process and restart it whenever the app's code changes, so an update of the
    software is always in use (an old server must never keep answering with old code)."""
    import subprocess
    import time
    cmd = [sys.executable, os.path.abspath(__file__), "run", "--serve"]
    if args.host:
        cmd += ["--host", args.host]
    if args.port:
        cmd += ["--port", str(args.port)]
    child = subprocess.Popen(cmd)
    stamp = _code_stamp()
    try:
        while True:
            time.sleep(2)
            if child.poll() is not None:          # the server stopped by itself (port in use, error ...)
                sys.exit(child.returncode)
            now_stamp = _code_stamp()
            if now_stamp != stamp:
                time.sleep(1.5)                   # let a multi-file update finish
                stamp = _code_stamp()
                print("\n  The software was updated - restarting the app with the new version ...\n", flush=True)
                child.terminate()
                child.wait(15)
                for _ in range(10):               # the port is free a moment after the old server stops
                    child = subprocess.Popen(cmd + ["--restart"])
                    time.sleep(3)
                    if child.poll() is None:
                        break
    except KeyboardInterrupt:
        pass
    finally:
        if child.poll() is None:
            child.terminate()
            child.wait(15)


def cmd_run(args):
    if not args.serve and not args.dev and not os.environ.get("NO_AUTO_RESTART"):
        return _run_watched(args)
    app = create_app()
    host = args.host or os.environ.get("HOST", "0.0.0.0")
    port = int(args.port or os.environ.get("PORT", "8000"))
    # On Windows a second copy can silently share the port with an older one, and then requests reach
    # either copy at random (old code keeps answering). Refuse to start a second copy instead.
    import socket
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(1)
        if probe.connect_ex(("127.0.0.1", port)) == 0:
            if args.restart:
                sys.exit(1)                       # the old copy is still stopping: the watcher tries again
            print(f"\n  Port {port} is already in use - Shankar Timber Mart (or another program) is already running.")
            print(f"  Open http://localhost:{port}, or close the other window first, then start again.\n")
            sys.exit(1)
    try:
        from waitress import serve
    except ImportError:
        serve = None
    print(f"\n  Shankar Timber Mart is running →  http://localhost:{port}")
    print("  (other computers/phones on the same Wi-Fi: http://<this-computer-IP>:%d)" % port)
    print("  It restarts by itself when the software is updated.\n", flush=True)
    # the WhatsApp sender (follow-up messages) runs next to the app: a phone linked before connects again now
    from app import wa_service
    wa_service.autostart(app, port)
    if serve and not args.dev:
        serve(app, host=host, port=port, threads=8)
    else:
        app.run(host=host, port=port, debug=args.dev, threaded=True)


def cmd_init(args):
    app = create_app()
    print("Database ready:", app.config["DATABASE"])
    print("Admin login: username 'admin' (password from ADMIN_PASSWORD in .env, default Admin@123 — change it!)")


def _ask_password(prompt="New password: "):
    while True:
        pw = getpass.getpass(prompt)
        try:
            validate_password(pw)
        except ApiError as e:
            print(" ", e.message)
            continue
        if getpass.getpass("Repeat password: ") != pw:
            print("  Passwords do not match")
            continue
        return pw


def cmd_create_user(args):
    app = create_app()
    conn = connect(app.config["DATABASE"])
    if conn.execute("SELECT 1 FROM users WHERE username = ? COLLATE NOCASE", (args.username,)).fetchone():
        sys.exit("That username already exists")
    pw = args.password or _ask_password()
    validate_password(pw)
    conn.execute("INSERT INTO users(username, full_name, role, password_hash, created_at) VALUES (?,?,?,?,?)",
                 (args.username.lower(), args.full_name, "admin" if args.admin else "employee", hash_password(pw),
                  now_str()))
    print("User created:", args.username)


def cmd_reset_password(args):
    app = create_app()
    conn = connect(app.config["DATABASE"])
    u = conn.execute("SELECT id FROM users WHERE username = ? COLLATE NOCASE", (args.username,)).fetchone()
    if not u:
        sys.exit("No such user")
    pw = args.password or _ask_password()
    validate_password(pw)
    conn.execute("UPDATE users SET password_hash = ?, is_active = 1, session_version = session_version + 1 "
                 "WHERE id = ?", (hash_password(pw), u[0]))
    print("Password reset and account activated for", args.username)


def cmd_backup(args):
    app = create_app()
    path = args.path or os.path.join(app.config["BACKUP_DIR"], f"manual_{now().strftime('%Y%m%d_%H%M%S')}.db")
    if str(app.config["DATABASE"]).startswith(("postgres://", "postgresql://")):
        sys.exit("The data is in the online Postgres database (DATABASE_URL). Its backups are managed by the "
                 "provider (Neon console → Backup & Restore).")
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    src = sqlite3.connect(app.config["DATABASE"])
    dst = sqlite3.connect(path)
    with dst:
        src.backup(dst)
    print("Backup written to", path)


def cmd_sample_prices(args):
    from app.sample_prices import apply_sample_prices
    app = create_app()
    conn = connect(app.config["DATABASE"])
    conn.execute("BEGIN IMMEDIATE")
    n = apply_sample_prices(conn)
    conn.execute("COMMIT")
    print(f"Sample rates and sizes set for {n} products (change them any time in Price List).")


def cmd_demo(args):
    from demo_data import load_demo
    load_demo(create_app())


def main():
    ap = argparse.ArgumentParser(description="Shankar Timber Mart management")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--host")
    r.add_argument("--port")
    r.add_argument("--dev", action="store_true", help="Flask debug server with auto-reload")
    r.add_argument("--serve", action="store_true", help=argparse.SUPPRESS)    # the server itself (under the watcher)
    r.add_argument("--restart", action="store_true", help=argparse.SUPPRESS)
    r.set_defaults(fn=cmd_run)
    sub.add_parser("init").set_defaults(fn=cmd_init)
    sub.add_parser("demo").set_defaults(fn=cmd_demo)
    sub.add_parser("sample-prices", help="set ready-made demo rates for every product (overwrites prices)"
                   ).set_defaults(fn=cmd_sample_prices)
    c = sub.add_parser("create-user")
    c.add_argument("username")
    c.add_argument("full_name")
    c.add_argument("--admin", action="store_true")
    c.add_argument("--password")
    c.set_defaults(fn=cmd_create_user)
    rp = sub.add_parser("reset-password")
    rp.add_argument("username")
    rp.add_argument("--password")
    rp.set_defaults(fn=cmd_reset_password)
    b = sub.add_parser("backup")
    b.add_argument("path", nargs="?")
    b.set_defaults(fn=cmd_backup)
    args = ap.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
