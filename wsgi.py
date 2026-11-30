"""WSGI entrypoint for Shankar Timber Mart (repo root)."""
import os
import sys

APP_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shankar-timber-mart")
if APP_DIR not in sys.path:
    sys.path.insert(0, APP_DIR)

if os.environ.get("VERCEL"):
    os.environ.setdefault("INSTANCE_DIR", "/tmp/shankar-timber-mart")
    os.environ.setdefault("SESSION_COOKIE_SECURE", "1")
    os.environ.setdefault("TRUST_PROXY", "1")

from app import create_app  # noqa: E402

app = create_app()

if __name__ == "__main__":
    app.run(debug=True)
