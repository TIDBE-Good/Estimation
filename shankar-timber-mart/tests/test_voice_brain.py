"""The voice agent's understanding (app/static/js/voicebrain.js) checked against thousands of spoken sentences:
names, mobile numbers, addresses, towns, products, sizes, colours, thickness, quantities, yes/no and commands,
in English, Tamil and Tanglish. The sentences live in tests/voice_brain_test.mjs (run with Node.js)."""
import os
import re
import shutil
import subprocess

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
NODE = shutil.which("node")


def _node_major():
    try:
        out = subprocess.run([NODE, "--version"], capture_output=True, text=True, timeout=20).stdout
        return int(re.match(r"v(\d+)", out.strip()).group(1))
    except Exception:  # noqa: BLE001 - any problem means "cannot run it here"
        return 0


@pytest.mark.skipif(not NODE or _node_major() < 22, reason="needs Node.js 22 or newer")
def test_voice_understanding():
    r = subprocess.run([NODE, "--no-warnings", os.path.join(HERE, "voice_brain_test.mjs")],
                       capture_output=True, text=True, encoding="utf-8", timeout=300)
    assert r.returncode == 0, (r.stdout[-6000:] + r.stderr[-3000:])
    assert "understood correctly" in r.stdout
