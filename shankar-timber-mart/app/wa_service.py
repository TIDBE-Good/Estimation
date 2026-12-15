"""Runs the WhatsApp sender (whatsapp-sender/sender.mjs, Baileys) by itself, in the background, next to the app.

Nobody has to start a program or copy a key: the admin opens Settings → WhatsApp, scans the QR code with the company
phone, and that's it. The sender stops when the app stops, and is started again with the app as soon as a number
is linked. While nobody looks at the QR code, a sender that is not linked stops itself (it is started again when the
QR code is opened).

Needs Node.js on the computer that runs the app.

On a serverless host (Vercel) the app cannot keep a program running, so the sender runs on another computer that is
always on (the shop computer or a small cloud server) and reaches the app over the internet with a sender key made in
Settings → WhatsApp: that is the "remote" mode. Everything else (QR code, follow-ups, chats, PDFs, ticks) works the
same, because the sender and the app only talk through the database.
"""
import os
import secrets
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

SENDER_DIR = Path(__file__).resolve().parent.parent / "whatsapp-sender"
QR_IDLE_SECONDS = 120         # QR code not looked at for this long: the not-linked sender stops itself
RETRY_SECONDS = 15
BUSY_EXIT = 3                 # sender.mjs: another sender already runs on this computer
EXIT_REASONS = {4: "old_node", 5: "install_failed"}   # sender.mjs: Node.js too old / not installed completely
LOG_MAX_BYTES = 1_000_000     # the log is started afresh when it grows past this

_lock = threading.Lock()
_proc = None                  # the sender started by this app
_phase = None                 # installing / starting / no_node / install_failed / failed
_error = ""
_last_try = 0.0
_last_qr_view = 0.0
_base_url = None


def remote():
    """The sender runs on another computer (always on Vercel; WA_SENDER_REMOTE=1 asks for it anywhere else)."""
    return bool(os.environ.get("VERCEL")) or os.environ.get("WA_SENDER_REMOTE", "").strip().lower() in ("1", "true", "yes")


def supported():
    """The app can start the sender itself, next to it."""
    return not remote() and (SENDER_DIR / "sender.mjs").exists()


def _instance(app):
    """The app's data folder (the same one the database and secret key use)."""
    return Path(os.environ.get("INSTANCE_DIR") or Path(__file__).resolve().parent.parent / "instance")


def _key_file(app):
    return _instance(app) / "wa_sender.key"


def managed_key(app):
    """The key the app gives to the sender it starts itself (kept in the instance folder, never in git)."""
    f = _key_file(app)
    try:
        k = f.read_text().strip()
        if k:
            return k
    except OSError:
        pass
    k = "wa_" + secrets.token_urlsafe(32)
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(k)
    return k


def is_managed_key(app, key):
    try:
        k = _key_file(app).read_text().strip()
    except OSError:
        return False
    return bool(k) and secrets.compare_digest(k, key)


def linked_before():
    """A phone was linked (and not unlinked) — creds.json gets "account" only once linking succeeded."""
    try:
        return '"account"' in (SENDER_DIR / "auth" / "creds.json").read_text(encoding="utf-8")
    except OSError:
        return False


def running():
    return _proc is not None and _proc.poll() is None


def qr_viewed():
    global _last_qr_view
    _last_qr_view = time.time()


def qr_idle():
    return time.time() - _last_qr_view > QR_IDLE_SECONDS


def _last_log_line(app):
    try:
        lines = [x.strip() for x in (_instance(app) / "whatsapp-sender.log").read_text(
            encoding="utf-8", errors="replace").splitlines() if x.strip()]
        return lines[-1][-200:] if lines else ""
    except OSError:
        return ""


def status(app=None):
    """What the app knows about starting the sender (shown while it is not online yet)."""
    if remote():
        return {"phase": "remote", "error": ""}
    if not supported():
        return {"phase": "unsupported", "error": ""}
    if _phase == "installing":
        return {"phase": "installing", "error": ""}
    if running():
        return {"phase": "starting", "error": ""}
    code = _proc.returncode if _proc is not None else None
    if code == BUSY_EXIT:
        return {"phase": "busy", "error": ""}
    if code in EXIT_REASONS:
        return {"phase": EXIT_REASONS[code], "error": _last_log_line(app) if app else ""}
    return {"phase": _phase, "error": _error}


def ensure(app, base_url=None, force=False):
    """Start the sender if it is not running. Cheap to call often."""
    global _last_try, _phase, _error, _base_url
    if app.config.get("TESTING") or not supported():
        return
    with _lock:
        if base_url:
            _base_url = base_url
        if running() or (_phase == "installing"):
            return
        code = _proc.returncode if _proc is not None else None
        # another copy of the app holds WhatsApp / Node.js too old: no use trying every few seconds
        wait = 120 if code in (BUSY_EXIT, 4) else RETRY_SECONDS
        if not force and time.time() - _last_try < wait:
            return
        _last_try = time.time()
        if not shutil.which("node"):
            _phase, _error = "no_node", ""
            return
        _phase, _error = "starting", ""
        key = managed_key(app)
        url = _base_url or "http://127.0.0.1:8000"
    threading.Thread(target=_start, args=(app, url, key), daemon=True).start()


def _start(app, url, key):
    global _proc, _phase, _error
    log_path = _instance(app) / "whatsapp-sender.log"
    try:
        if log_path.stat().st_size > LOG_MAX_BYTES:
            log_path.replace(log_path.with_suffix(".old.log"))      # keep one old log, start a new one
    except OSError:
        pass
    flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    installed = SENDER_DIR / "node_modules" / "@whiskeysockets" / "baileys" / "package.json"
    if not installed.exists() or (_proc is not None and _proc.returncode == 5):
        _phase = "installing"
        npm = shutil.which("npm")
        _error = ""
        try:
            if not npm:
                raise RuntimeError("npm (part of Node.js) was not found")
            with open(log_path, "a", encoding="utf-8") as log:
                r = subprocess.run([npm, "install", "--omit=dev", "--no-audit", "--no-fund"], cwd=SENDER_DIR,
                                   stdout=log, stderr=subprocess.STDOUT, timeout=900, creationflags=flags)
            ok = r.returncode == 0
        except Exception as e:  # noqa: BLE001 - shown on the page
            ok = False
            _error = str(e)[:200]
        if not ok:
            _phase = "install_failed"
            _error = _error or _last_log_line(app)
            return
    env = dict(os.environ, APP_URL=url, SENDER_KEY=key, SENDER_MANAGED="1", PARENT_PID=str(os.getpid()))
    try:
        with open(log_path, "a", encoding="utf-8") as log:     # the sender keeps its own handle to the log
            _proc = subprocess.Popen(["node", "sender.mjs"], cwd=SENDER_DIR, env=env, stdin=subprocess.DEVNULL,
                                     stdout=log, stderr=subprocess.STDOUT, creationflags=flags)
        _phase = "starting"
    except Exception as e:  # noqa: BLE001
        _phase, _error = "failed", str(e)[:200]


def autostart(app, port):
    """Called when the app starts: a number linked before is connected again straight away."""
    if linked_before():
        ensure(app, f"http://127.0.0.1:{port}", force=True)


def stop():
    if running():
        _proc.terminate()
