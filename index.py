"""Vercel entrypoint for Shankar Timber Mart (the Flask app lives in ./shankar-timber-mart).

DEMO ONLY: Vercel's project folder is read-only and only /tmp is writable, and /tmp is wiped
on cold starts and every deploy. The SQLite database therefore starts empty again regularly.
For real shop use, run the app on the shop PC or on a host with a persistent disk.

Set these in Vercel -> Project -> Settings -> Environment Variables:
  ADMIN_PASSWORD   password for the 'admin' login (otherwise the default Admin@123 is used)
  SECRET_KEY       a long random string (otherwise everyone is logged out on each cold start)
"""
import os
import sys

APP_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shankar-timber-mart")
sys.path.insert(0, APP_DIR)

if os.environ.get("VERCEL"):
    # the only writable place on Vercel
    os.environ.setdefault("INSTANCE_DIR", "/tmp/shankar-timber-mart")
    # Vercel serves over HTTPS behind its proxy
    os.environ.setdefault("SESSION_COOKIE_SECURE", "1")
    os.environ.setdefault("TRUST_PROXY", "1")

from app import create_app  # noqa: E402

app = create_app()
