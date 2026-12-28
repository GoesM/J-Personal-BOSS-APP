"""Create a POSIX tarball, extract it, then run the packaged app in isolation."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile


EXECUTABLES = {"j-personal-boss-app", "chrome-sandbox", "chrome_crashpad_handler", "install-launcher.sh"}


def mode(name, directory):
    executable = Path(name).name in EXECUTABLES or re.search(r"\.so(\.\d+)*$", Path(name).name)
    return 0o755 if directory or executable else 0o644


def portable(entry):
    if not entry.isfile() and not entry.isdir():
        raise ValueError(f"Unsupported entry {entry.name}")
    entry.mode = mode(entry.name, entry.isdir())
    entry.uid = entry.gid = 0
    entry.uname = entry.gname = "root"
    return entry


def keyring(work, env):
    daemon = shutil.which("gnome-keyring-daemon")
    if daemon:
        return daemon
    # The minimal Ubuntu 24.04 WSL image lacks Secret Service. Retrieve the
    # distro's signed-index packages in a disposable, non-root directory only.
    if not shutil.which("apt-get") or "24.04" not in Path("/etc/os-release").read_text():
        raise RuntimeError("Linux packaging requires gnome-keyring-daemon and libsecret")
    packages = work / "packages"
    packages.mkdir()
    subprocess.run(["apt-get", "-o", "Acquire::Retries=1", "-o", "Acquire::http::Timeout=20",
                    "download", "gnome-keyring", "libgck-1-0", "libgcr-base-3-1", "libsecret-1-0",
                    "libsecret-common"], cwd=packages, check=True, timeout=100)
    tools = work / "keyring"
    for package in packages.glob("*.deb"):
        subprocess.run(["dpkg-deb", "-x", package, tools], check=True)
    env["LD_LIBRARY_PATH"] = str(tools / "usr/lib/x86_64-linux-gnu")
    return str(tools / "usr/bin/gnome-keyring-daemon")


def smoke(work, app):
    # Never connect to a real session bus, keyring, user profile or database.
    env = {k: os.environ[k] for k in ("PATH", "LANG", "DISPLAY", "XAUTHORITY", "LEADER_SMOKE_TRACE") if k in os.environ}
    for key in ("HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_RUNTIME_DIR", "XDG_CACHE_HOME", "TMPDIR"):
        (work / key).mkdir(mode=0o700)
        env[key] = str(work / key)
    env.update(XDG_CURRENT_DESKTOP="GNOME", GSETTINGS_BACKEND="memory", NO_AT_BRIDGE="1",
               DBUS_SYSTEM_BUS_ADDRESS="unix:path=" + str(work / "absent.sock"))
    env["KEYRING"] = keyring(work, env)
    subprocess.run([app / "install-launcher.sh"], env=env, cwd=work, check=True)
    entry = work / "XDG_DATA_HOME/applications/j-personal-boss-app.desktop"
    launcher = entry.read_text()
    exe = app / "j-personal-boss-app"
    if "Name=J人-团队APP" not in launcher.splitlines() or f'Exec="{exe}"' not in launcher or f'Icon={app}/resources/app/src/team-icons/INTJ.png' not in launcher:
        raise RuntimeError("Unexpected Linux desktop entry")
    start = """
        set -eu
        mkdir -m 700 "$HOME/keys"
        printf '%s' isolated-fixture | "$KEYRING" --unlock --components=secrets --control-directory="$HOME/keys"
        "$KEYRING" --start --components=secrets --control-directory="$HOME/keys"
        exec "$@"
    """
    args = ["dbus-run-session", "--", "sh", "-c", start, "sh", str(exe), "--smoke-test", "--disable-gpu", "--ozone-platform=x11"]
    if not env.get("DISPLAY") and shutil.which("xvfb-run"):
        args = ["xvfb-run", "-a"] + args
    result = subprocess.run(args, cwd=work, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=390)
    log = result.stdout.decode("utf-8", "replace")
    if result.returncode or "PASS packaged UI:" not in log:
        print(log[-4500:], file=sys.stderr)
        raise RuntimeError(f"Linux smoke failed ({result.returncode})")
    if f'Icon={app}/resources/app/src/team-icons/ENFP.png' not in entry.read_text():
        raise RuntimeError("Linux desktop icon was not refreshed")
    print(next(line for line in log.splitlines() if "PASS packaged UI:" in line))


def digest(file):
    with file.open("rb") as source:
        return hashlib.file_digest(source, "sha256").digest()


def verify(src, target):
    # Compare a clean copy made from today's runtime + app against *both*
    # artifacts. A stale unpacked directory must never legitimize a stale tar.
    unpacked = target.parent / src.name
    if unpacked.is_symlink() or target.is_symlink():
        raise ValueError("Unexpected link in release directory")
    expected = {file.relative_to(src.parent): file for file in [src, *src.rglob("*")]}
    installed = {file.relative_to(target.parent): file for file in [unpacked, *unpacked.rglob("*")]}
    if expected.keys() != installed.keys() or any(f.is_symlink() for f in installed.values()):
        raise ValueError("Linux package file list changed")
    with tarfile.open(target, "r:gz") as package:
        for item in package:
            key = Path(item.name)
            original = expected.pop(key, None)
            if not original or item.name != key.as_posix() or item.mode != mode(key, original.is_dir()):
                raise ValueError(f"Invalid archive entry {item.name}")
            disk = installed[key]
            if item.isdir() and original.is_dir() and disk.is_dir():
                continue
            if not item.isfile() or not original.is_file() or not disk.is_file():
                raise ValueError(f"Unexpected archive type for {item.name}")
            with package.extractfile(item) as data:
                if not digest(original) == digest(disk) == hashlib.file_digest(data, "sha256").digest():
                    raise ValueError(f"Linux package differs from source: {item.name}")
    if expected:
        raise ValueError(f"Missing archive entry: {next(iter(expected))}")
    print(f"PASS verified Linux release {target.name} ({len(installed)} entries)")


def build(stage, version, action):
    if not re.fullmatch(r"\d+\.\d+\.\d+", version) or stage.parent != Path("release") or not stage.name.startswith(".build-linux-"):
        raise ValueError("Unexpected Linux build path or version")
    src = stage / ("linux-" + version)
    target = stage / f"J-Personal-BOSS-APP-{version}-linux-x64.tar.gz"
    if action == "verify":
        verify(src, stage.parent / target.name)
        return
    if action != "build":
        raise ValueError("Unexpected packaging action")
    print(f"Packaging {target.name}", flush=True)
    with tarfile.open(target, "x:gz", compresslevel=6) as archive:
        archive.add(src, arcname=src.name, filter=portable)
    with tempfile.TemporaryDirectory(prefix="boss-linux-") as directory:
        work = Path(directory)
        with tarfile.open(target) as archive:
            archive.extractall(work / "测试 release", filter="data")
        app = work / "测试 release" / src.name
        for file in src.rglob("*"):
            if file.is_file() and digest(file) != digest(app / file.relative_to(src)):
                raise ValueError(f"Linux archive mismatch: {file}")
        for name in EXECUTABLES:
            if (app / name).stat().st_mode & 0o7777 != 0o755:
                raise ValueError(f"Linux executable bit missing: {name}")
        manifest = json.loads((app / "resources/app/package.json").read_text())
        if manifest["version"] != version or not (app / "用户指南.html").is_file():
            raise ValueError("Linux version or guide missing")
        print("PASS Linux archive contents, executable bits and version", flush=True)
        smoke(work, app)


if __name__ == "__main__":
    build(Path(sys.argv[1]), sys.argv[2], sys.argv[3])
