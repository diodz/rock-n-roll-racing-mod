"""Build the private or cartridge-free family browser engine, or launch the private edition."""
import argparse
import http.client
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
import webbrowser

from dev import LOCAL_ROM, ROOT, build_paths, ensure_source_alias, toolchain, validated_rom
from assetlib.library import prepare

PRIVATE_ENGINE = ROOT / ".local/build/native/rnr.wasm"
PRIVATE_LOADER = ROOT / "web/build/native/rnr.js"


def serving_game(port):
    """Avoid opening an unrelated application that owns the same port."""
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=.25)
    try:
        # On Windows even a refused loopback connection can take two seconds.
        try:
            client.connect()
        except (ConnectionRefusedError, TimeoutError):
            return False
        client.sock.settimeout(2)
        client.request("GET", "/")
        response = client.getresponse()
        if response.status != 200 or response.read(65536) != (ROOT / "web/index.html").read_bytes():
            sys.exit(f"Port {port} is in use. Online play needs port 8080. For local play, try python scripts/web.py open --port {port+1}")
        client.request("GET", "/local/loader")
        if client.getresponse().status != 405:
            sys.exit(f"Restart the older game server on port {port} before opening this build.")
        return True
    except (OSError, http.client.HTTPException) as exc:
        sys.exit(f"Cannot verify the local game on port {port}. {exc}")
    finally:
        client.close()


def online_status():
    client = http.client.HTTPConnection("127.0.0.1", 8091, timeout=.5)
    try:
        client.request("GET", "/status")
        response = client.getresponse()
        if response.status != 200:
            sys.exit("Port 8091 is busy. Close the conflicting service first.")
        status = json.loads(response.read(4096))
        if status.get("service") != "rnr-online-v1":
            sys.exit("Another application is using port 8091.")
        return status
    except (ConnectionError, TimeoutError, http.client.RemoteDisconnected):
        return None
    finally:
        client.close()


def start_online():
    status = online_status()
    if status and status["ready"]:
        return
    print("Starting the Cloudflare guest page for up to two hours. Select Online in Player setup to invite a driver.", flush=True)
    logs = ROOT / ".local"
    logs.mkdir(exist_ok=True)
    for attempt in range(3):
        process = None
        if not status:
            with (logs / "online.log").open("ab") as log:
                process = subprocess.Popen(
                    ["node", "server/online.mjs"], cwd=ROOT, stdin=subprocess.DEVNULL,
                    stdout=log, stderr=log, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    start_new_session=os.name != "nt")
        for _ in range(120):
            time.sleep(.5)
            status = online_status()
            if status and status["ready"]:
                return
            if process and process.poll() is not None:
                if process.returncode == 0:
                    sys.exit("Online play stopped.")
                break
        else:
            sys.exit("The invitation service is taking too long. Check .local/online.log.")
        if attempt < 2:
            time.sleep(2 ** (attempt + 1))
            status = online_status()
            if status and status["ready"]:
                return
    sys.exit("The invitation service could not start. See .local/online.log and try again.")


def open_game(port, online=False, mods=False, launch=True):
    for file in (PRIVATE_LOADER, PRIVATE_ENGINE):
        if not file.is_file():
            sys.exit("Build the game first with python scripts/web.py build")
    if not serving_game(port):
        if not (ROOT / "server/node_modules/ws").is_dir():
            sys.exit("Install the room service first with npm ci --prefix server")
        # Keep a local server available after the shortcut window closes.
        server = subprocess.Popen(
            ["node", "server/server.mjs", "--port", str(port)], cwd=ROOT,
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            start_new_session=os.name != "nt")
        for _ in range(40):
            time.sleep(.1)
            if serving_game(port):
                break
            if server.poll() is not None:
                sys.exit("The server could not start. Run python scripts/web.py serve for details.")
        else:
            server.terminate()
            sys.exit("The local game server did not respond.")
    if online:
        start_online()
    url = f"http://127.0.0.1:{port}/" + ("?mods=1" if mods else "")
    if mods:
        client = http.client.HTTPConnection("127.0.0.1",port,timeout=3)
        try:
            client.request("GET", "/local/mods")
            if client.getresponse().status != 405:
                raise ValueError("This game server predates mods. Restart the local game server first.")
        finally:
            client.close()
    if not launch:
        return url
    print(f"Open {url}")
    print("Press G at the title screen. Click the game or press a key to enable sound.")
    if not webbrowser.open(url):
        sys.exit("Open the game address shown above in Chrome.")


def build(jobs, family=False, audit=False, physics=False, native_physics=False, native_only=False,
          recovery=False):
    if family and recovery:
        raise ValueError("Recovery is a separate private laptop build")
    physics = physics or native_physics
    if (audit or physics or native_only) and not family:
        raise ValueError('Diagnostics require a separate family build')
    if native_only and (audit or physics):
        raise ValueError('The native-only candidate cannot run compatibility diagnostics')
    if audit and physics:
        raise ValueError('The physics check requires the library engine')
    release = family and not (audit or physics or native_only)
    native_only = native_only or release or (not family and not recovery)
    if not audit:
        subprocess.run([sys.executable, "-B", "scripts/course_catalog.py", "--check"],
                       cwd=ROOT, check=True)
    if not family:
        try:
            prepare(validated_rom(LOCAL_ROM)[0] if LOCAL_ROM.exists() else None)
        except (OSError, ValueError) as exc:
            sys.exit(f"Rebuilding requires a verified private library or USA import. Run python scripts/dev.py import-rom with your file path.\n{exc}")
    if os.name == "nt":
        src, native = build_paths()
        ensure_source_alias(src)
        out = native.with_name(src.parent.name + "-web")
        sdk_default = native.parent.parent / "emsdk"
        cmake, _, _ = toolchain()
        ninja = shutil.which("ninja") or str(cmake.parents[2] / "Ninja/ninja.exe")
    else:
        src, out = ROOT, ROOT / "build/browser"
        sdk_default = Path.home() / "emsdk"
        cmake, ninja = shutil.which("cmake"), shutil.which("ninja")
        if not cmake or not ninja:
            sys.exit("Install CMake and Ninja and add them to PATH.")
    if audit:
        out = out.with_name(out.name + '-audit')
    elif physics:
        out = out.with_name(out.name + ('-physics-native' if native_physics else '-physics'))
    elif not family and native_only:
        out = out.with_name(out.name + '-laptop')
    elif native_only:
        out = out.with_name(out.name + '-native-only')
    sdk = Path(os.environ.get("EMSDK", sdk_default))
    compiler = sdk / "upstream/emscripten"
    tool = compiler / "cmake/Modules/Platform/Emscripten.cmake"
    if not tool.is_file():
        sys.exit(f"Install and activate emsdk or set EMSDK. Expected {tool}")
    env = os.environ.copy()
    env["PATH"] = os.pathsep.join((str(compiler), str(sdk), str(Path(ninja).parent),
                                    str(Path(cmake).parent), env["PATH"]))
    env["EMSDK"] = str(sdk)
    out.mkdir(parents=True, exist_ok=True)
    subprocess.run([cmake, "-S", src / "game", "-B", out, "-G", "Ninja",
                    f"-DCMAKE_TOOLCHAIN_FILE={tool.as_posix()}", "-DCMAKE_BUILD_TYPE=Release",
                    f"-DCMAKE_MAKE_PROGRAM={Path(ninja).as_posix()}",
                    "-DRNR_ROM_AUDIT=" + ("ON" if audit else "OFF"),
                    "-DRNR_PRIVATE_LAPTOP=" + ("OFF" if family else "ON"),
                    "-DRNR_NATIVE_ONLY=" + ("ON" if native_only else "OFF"),
                    "-DRNR_PHYSICS_CHECK=" + ("ON" if physics else "OFF"),
                    "-DRNR_PHYSICS_NATIVE=" + ("ON" if not audit and
                                              (native_physics or not physics) else "OFF")],
                   env=env, cwd=out, check=True)
    targets = ["rnr_family" if family else "rnr"]
    if native_physics:
        targets.append("test_rnr_object_span")
    subprocess.run([cmake, "--build", out, "--target", *targets, "-j", str(jobs)],
                   env=env, cwd=out, check=True)
    if native_physics:
        subprocess.run(["node", out / "frontend/web/test_rnr_object_span.js"],
                       env=env, cwd=out, check=True)
    engine = out / "frontend/web"
    if family:
        # Never pull from the private output directory, even if a previous
        # embedded build exists. No title snapshot, ROM import or public copy.
        engine = engine / "family"
    if native_only:
        # Reject any surviving compatibility dispatcher, renderer or audio CPU.
        symbols = (engine / "rnr.js.symbols").read_text(encoding="utf-8")
        forbidden = ("js_v10_2_compact", "js_v10_2_step", "js_v10_2_timing",
                     "js_v10_2_scheduler", "js_v10_2_ppu", "jsv10_2_ppu", "rnr_dispatch",
                     "sc_static_apu", "SC_STATIC_SNES", "smp_exact", "js_dsp_v10_33")
        required = (":rnr_native_only", ":rnr_score15_", ":rnr_mixer15_until")
        if any(name not in symbols for name in required) or any(name in symbols for name in forbidden):
            sys.exit("Unexpected compatibility code or missing native-only marker in symbol map")
    if family:
        if native_only:
            folder = "family" if release else "native-only"
            label = "native Family" if release else "offline native-only Family"
        elif audit:
            folder, label = "rom-audit", "offline trace"
        elif native_physics:
            folder, label = "physics-native", "experimental native physics"
        elif physics:
            folder, label = "physics", "offline physics check"
        dest = ROOT / ".local" / folder
        dest.mkdir(parents=True, exist_ok=True)
        for name in ("rnr.wasm", "rnr.js"):
            shutil.copyfile(engine / name, dest / name)
        print(f"Built the {label} engine in .local/{folder}.")
        return
    dest = ROOT / "web/build"
    binary = ROOT / ".local/build/rnr.wasm" if recovery else PRIVATE_ENGINE
    loader = dest / "rnr.js" if recovery else PRIVATE_LOADER
    loader.parent.mkdir(parents=True, exist_ok=True)
    # Never place the private library-bearing binary in web/ or public staging.
    binary.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(engine / "rnr.wasm", binary)
    shutil.copyfile(engine / "rnr.js", loader)
    for name in ("THIRD-PARTY-NOTICES.txt", "SNES9X-LICENSE.txt", "SDL-LICENSE.txt"):
        shutil.copyfile(ROOT / "game" / name, dest / name)
    subprocess.run(["node", "scripts/title.mjs", *(["--recovery"] if recovery else [])],
                   cwd=ROOT, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("build", "recovery", "family", "audit", "physics", "physics-native", "native-only", "run", "serve", "test", "open", "online"))
    parser.add_argument("--jobs", type=int, default=6)
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    if args.jobs < 1:
        parser.error("--jobs must be positive")
    if not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")
    if args.command == "online" and args.port != 8080:
        parser.error("Use port 8080 for online play.")
    if args.command in ("open", "online"):
        open_game(args.port, online=args.command=="online")
    elif args.command != "serve":
        build(args.jobs, family=args.command in ("family", "audit", "physics", "physics-native", "native-only"),
              audit=args.command == "audit", physics=args.command == "physics",
              native_physics=args.command == "physics-native", native_only=args.command == "native-only",
              recovery=args.command == "recovery")
    if args.command in ("serve", "run"):
        subprocess.run(["node", "server/server.mjs", "--port", str(args.port)], cwd=ROOT, check=True)
    if args.command == "test":
        subprocess.run(["node", "scripts/local-race10.mjs", "--native"], cwd=ROOT, check=True)
