"""Vercel entrypoint for Shankar Timber Mart (the Flask app lives in ./shankar-timber-mart).

Data is stored in PostgreSQL (Neon) when DATABASE_URL or POSTGRES_URL is set: connect the database in
Vercel -> Project -> Storage. Without it the app falls back to SQLite in /tmp, which Vercel wipes.

Set these in Vercel -> Project -> Settings -> Environment Variables:
  DATABASE_URL     added automatically when a Neon database is connected to the project
  ADMIN_PASSWORD   password for the first 'admin' login (otherwise the default Admin@123 is used)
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
