"""Compile and run the browser scanline regression without a game or a full build."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from dev import ROOT, build_paths


def main():
    default = build_paths()[1].parent.parent / "emsdk" if os.name == "nt" else Path.home() / "emsdk"
    sdk = Path(os.environ.get("EMSDK", default))
    env = os.environ.copy()
    env["PATH"] = os.pathsep.join((str(sdk / "upstream/emscripten"), str(sdk), env["PATH"]))
    emcc = shutil.which("emcc", path=env["PATH"])
    node = shutil.which("node")
    if not emcc or not node:
        sys.exit("Install Node and activate emsdk or set EMSDK to the SDK directory.")
    with TemporaryDirectory(prefix="rnr-scanlines-") as tmp:
        output = Path(tmp) / "deferred.cjs"
        subprocess.run([emcc, "-std=c11", "-O2", "-sENVIRONMENT=node", "-sEXIT_RUNTIME=1",
                        "-Iruntime", "-Igenerated/current/v10_2/timing",
                        "runtime/v10_2_ppu.c", "runtime/v10_2_renderer.c",
                        "tests/native/test_rnr_deferred.c", "-o", output],
                       cwd=ROOT / "game", env=env, check=True)
        subprocess.run([node, output], cwd=tmp, check=True)


if __name__ == "__main__":
    main()
