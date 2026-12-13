"""Windows development commands; Python standard library only."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
ROM_SIZE = 1_048_576
ROM_SHA256 = "9d721753301278325c851f1843d669a697aed757dcf6495a31fc31ddf664b182"
LOCAL_ROM = ROOT / ".local" / "rom" / "Rock n' Roll Racing (USA).sfc"


def execute(args: list[str | Path], **kwargs) -> None:
    command = [str(arg) for arg in args]
    print(subprocess.list2cmdline(command), flush=True)
    subprocess.run(command, check=True, **kwargs)


def validated_rom(path: Path) -> tuple[bytes, bool]:
    """Accept the supported dump, optionally removing its 512-byte copier header."""
    size = path.stat().st_size
    if size not in (ROM_SIZE, ROM_SIZE + 512):
        raise ValueError(f"Unsupported ROM size: {size:,} bytes; expected {ROM_SIZE:,} (+ optional 512-byte copier header).")
    data = path.read_bytes()
    headered = size == ROM_SIZE + 512
    if headered:
        data = data[512:]
    digest = hashlib.sha256(data).hexdigest()
    if digest != ROM_SHA256:
        raise ValueError(f"Unsupported ROM SHA-256: {digest}\nExpected USA SNES dump: {ROM_SHA256}")
    return data, headered


def build_paths() -> tuple[Path, Path]:
    workspace_id = hashlib.sha256(str(ROOT).casefold().encode()).hexdigest()[:8]
    base = Path(os.environ["LOCALAPPDATA"]) / "RockNRollRacingMod"
    # Preserve settings and saves in the original single-player build.
    return base / "workspaces" / workspace_id / "source", base / "build" / (workspace_id + "-localplay")


def ensure_source_alias(source: Path) -> None:
    # CMake's Visual Studio VerifyGlobs command does not quote an '&' in a path.
    # Keep source edits here, while generated commands use a safe directory junction.
    source.parent.mkdir(parents=True, exist_ok=True)
    if os.path.lexists(source):
        if not source.is_junction() or not source.samefile(ROOT):
            raise ValueError(f"Refusing to use an unexpected workspace alias: {source}")
        return
    # PowerShell's structured arguments avoid cmd.exe interpretation of '&'.
    command = (
        "$ErrorActionPreference='Stop'; "
        "New-Item -ItemType Junction -Path $env:RNR_SOURCE_ALIAS "
        "-Target $env:RNR_WORKSPACE | Out-Null"
    )
    env = os.environ.copy()
    env.update(RNR_SOURCE_ALIAS=str(source), RNR_WORKSPACE=str(ROOT))
    execute(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", command], env=env)
    if not source.is_junction() or not source.samefile(ROOT):
        raise ValueError("Workspace alias creation did not produce the expected junction.")


def toolchain() -> tuple[Path, Path, str]:
    if sys.platform != "win32":
        raise ValueError("The launcher requires Windows and Visual Studio C++ Build Tools.")
    vswhere = Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Microsoft Visual Studio/Installer/vswhere.exe"
    if not vswhere.is_file():
        raise ValueError("Install Visual Studio 2022 or newer Build Tools with Desktop development with C++ and CMake tools.")
    result = subprocess.run(
        [str(vswhere), "-latest", "-products", "*", "-requires", "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-format", "json"],
        check=True, capture_output=True, text=True, encoding="utf-8-sig",
    )
    installations = json.loads(result.stdout)
    if not installations:
        raise ValueError("Visual Studio is missing the x64 C/C++ toolchain. Add Desktop development with C++ in Visual Studio Installer.")
    installation = installations[0]
    major = int(installation["installationVersion"].split(".")[0])
    generators = {17: "Visual Studio 17 2022", 18: "Visual Studio 18 2026"}
    if major not in generators:
        raise ValueError(f"Visual Studio {major} needs an updated generator selection in scripts/dev.py.")
    bundled = Path(installation["installationPath"]) / "Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe"
    cmake = bundled if bundled.is_file() else Path(shutil.which("cmake") or "cmake.exe")
    ctest = cmake.with_name("ctest.exe")
    if not cmake.is_file() or not ctest.is_file():
        raise ValueError("Install C++ CMake tools for Windows in Visual Studio Installer.")
    return cmake, ctest, generators[major]


def configure(cmake: Path, source: Path, build: Path, generator: str) -> None:
    ensure_source_alias(source)
    args: list[str | Path] = [cmake, "-S", source / "game", "-B", build, "-G", generator, "-A", "x64"]
    # Reuse an existing SDL download when bootstrapping this workspace.
    # Otherwise upstream CMake fetches and verifies its pinned SDL archive.
    cached_sdl = source / "build/_deps/rnr_sdl-src"
    if (cached_sdl / "CMakeLists.txt").is_file():
        args.append(f"-DFETCHCONTENT_SOURCE_DIR_RNR_SDL={cached_sdl}")
    execute(args)


def make_build(cmake: Path, source: Path, build: Path, generator: str, jobs: int) -> None:
    ensure_source_alias(source)
    if not (build / "CMakeCache.txt").is_file():
        configure(cmake, source, build, generator)
    execute([cmake, "--build", build, "--config", "Release", "--parallel", str(jobs)])


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["doctor", "configure", "build", "test", "run", "check-rom", "import-rom", "verify", "smoke"])
    parser.add_argument("rom", nargs="?", type=Path, help="Your existing ROM file (check-rom/import-rom/verify/smoke).")
    parser.add_argument("--jobs", type=int, default=4, help="Parallel build jobs (default: 4).")
    args = parser.parse_args()
    if args.rom is not None and args.command not in ("check-rom", "import-rom", "verify", "smoke"):
        parser.error(f"{args.command} does not accept a ROM path; use import-rom first")
    if args.jobs < 1:
        parser.error("--jobs must be positive")
    if args.command in ("check-rom", "import-rom"):
        if args.rom is None:
            parser.error(f"{args.command} requires a path to your ROM")
        data, headered = validated_rom(args.rom)
        print(f"Verified USA SNES ROM: {ROM_SIZE:,} bytes, SHA-256 {ROM_SHA256}")
        if headered:
            print("Verified after removing a 512-byte copier header in memory; input file unchanged.")
        if args.command == "import-rom":
            LOCAL_ROM.parent.mkdir(parents=True, exist_ok=True)
            LOCAL_ROM.write_bytes(data)
            print(f"Local copy: {LOCAL_ROM}")
        return 0
    if args.command == "verify":
        rom = args.rom or LOCAL_ROM
        _, headered = validated_rom(rom)
        if headered:
            raise ValueError("Run import-rom first; the upstream verifier requires an unheadered copy.")
        execute([sys.executable, ROOT / "game/tools/verify_v10_2_production.py", rom])
        return 0
    cmake, ctest, generator = toolchain()
    source, build = build_paths()
    if args.command == "doctor":
        execute([cmake, "--version"])
        print(f"Python: {sys.version.split()[0]}\nGenerator: {generator}\nWorkspace: {ROOT}\nSource alias: {source}\nBuild output: {build}\nLauncher: {build / 'release/Launcher.exe'}")
        if LOCAL_ROM.is_file():
            validated_rom(LOCAL_ROM)
            print(f"ROM: verified ({LOCAL_ROM})")
        else:
            print("ROM: missing; building and ROM-free tests are available.")
        return 0
    if args.command == "configure":
        configure(cmake, source, build, generator)
        return 0
    # Validate supplied game data before spending time on a smoke-test build.
    smoke_rom = args.rom or LOCAL_ROM
    if args.command == "smoke":
        _, headered = validated_rom(smoke_rom)
        if headered:
            raise ValueError("Run import-rom first; smoke requires an unheadered copy.")
    make_build(cmake, source, build, generator, args.jobs)
    if args.command == "test":
        env = os.environ.copy()
        if LOCAL_ROM.is_file() and "RNR_ROM" not in env:
            validated_rom(LOCAL_ROM)
            env["RNR_ROM"] = str(LOCAL_ROM)
        execute([ctest, "--test-dir", build, "-C", "Release", "--output-on-failure"], env=env)
    elif args.command == "run":
        launcher = build / "release/Launcher.exe"
        if LOCAL_ROM.is_file():
            data, _ = validated_rom(LOCAL_ROM)
            destination = launcher.parent / "Rom" / LOCAL_ROM.name
            destination.parent.mkdir(parents=True, exist_ok=True)
            if not destination.is_file() or destination.read_bytes() != data:
                destination.write_bytes(data)
        else:
            print("Use Browse ROM in the launcher to select your supported USA SNES dump.")
        subprocess.Popen([str(launcher)], cwd=launcher.parent)
        print(f"Opened {launcher}")
    elif args.command == "smoke":
        execute([build / "Release/v10_2_real_boot.exe", smoke_rom, "--frames", "600"])
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        raise SystemExit(1)
