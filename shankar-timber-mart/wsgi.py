"""WSGI entrypoint for Shankar Timber Mart when deployed from this directory (e.g. Vercel Root Directory = shankar-timber-mart)."""
import os

if os.environ.get("VERCEL"):
    os.environ.setdefault("INSTANCE_DIR", "/tmp/shankar-timber-mart")
    os.environ.setdefault("SESSION_COOKIE_SECURE", "1")
    os.environ.setdefault("TRUST_PROXY", "1")

from app import create_app

app = create_app()

if __name__ == "__main__":
    app.run(debug=True)
