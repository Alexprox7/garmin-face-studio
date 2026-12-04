"""Garmin Face Studio - local server.

    python studio/server.py            -> opens http://127.0.0.1:8765 in the browser

Serves the editor (web/) and a small JSON API: projects, sprite import, code generation,
build, simulator, install on the watch over USB, and a tester for web data sources.
Listens on 127.0.0.1 only.
"""
import json, os, re, shutil, subprocess, sys, threading, time, urllib.error, urllib.parse, urllib.request, webbrowser
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

import generator, sprites

ROOT = Path(__file__).resolve().parent
WEB, PROJECTS, TEMPLATES, OUT = ROOT / "web", ROOT / "projects", ROOT / "templates", ROOT / "out"
KEY = Path.home() / ".clawdwatch" / "developer_key.der"
PORT = 8765
NAME_RE = re.compile(r"^[A-Za-z0-9 _-]{1,60}$")


def sdk_bin():
    cands = []
    cfg = Path(os.environ.get("APPDATA", "")) / "Garmin/ConnectIQ/current-sdk.cfg"
    if cfg.exists():
        cands.append(Path(cfg.read_text().strip()) / "bin")
    base = Path(os.environ.get("APPDATA", "")) / "Garmin/ConnectIQ/Sdks"
    if base.exists():
        cands += sorted((p / "bin" for p in base.iterdir()), reverse=True)
    for c in cands:
        if (c / "monkeybrains.jar").exists():
            return c
    raise RuntimeError("SDK Connect IQ non trovato: vedi README.md, Requisiti")


def slug(name):
    s = re.sub(r"[^A-Za-z0-9]+", "-", name).strip("-").lower()
    return s or "quadrante"


def build(project):
    out = OUT / slug(project.get("name", ""))
    if out.exists():
        shutil.rmtree(out / "source", ignore_errors=True)
    generator.write(project, out)
    prg = out / "bin" / (slug(project.get("name", "")) + ".prg")
    prg.parent.mkdir(parents=True, exist_ok=True)
    if not KEY.exists():
        raise RuntimeError(f"Chiave sviluppatore mancante: {KEY}")
    cmd = ["java", "-Xss64m", "-Xms1g", "-Dfile.encoding=UTF-8", "-cp", str(sdk_bin() / "monkeybrains.jar"),
           "com.garmin.monkeybrains.Monkeybrains", "-f", str(out / "monkey.jungle"), "-d", project.get("device", "venusq2"),
           "-o", str(prg), "-y", str(KEY), "-l", "0"]  # -l 0: generated code is dynamically typed
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    log = "\n".join(l for l in (r.stdout + r.stderr).splitlines() if "No supported languages" not in l)
    ok = r.returncode == 0 and prg.exists()
    return {"ok": ok, "log": log, "prg": str(prg) if ok else None, "size": prg.stat().st_size if ok else 0, "dir": str(out)}


def simulate(prg, device):
    b = sdk_bin()
    running = "simulator.exe" in subprocess.run(["tasklist"], capture_output=True, text=True).stdout.lower()
    if not running:
        subprocess.Popen(["cmd", "/c", str(b / "connectiq.bat")], creationflags=0x08000000)
        time.sleep(7)
    subprocess.Popen(["cmd", "/c", str(b / "monkeydo.bat"), prg, device], creationflags=0x08000000)
    return {"ok": True, "log": "Simulatore avviato" + ("" if running else " (prima apertura: qualche secondo)")}


INSTALL_PS = r"""
$sh = New-Object -ComObject Shell.Application
$dev = $sh.NameSpace(17).Items() | Where-Object { $_.Type -match 'portatile|portable' -and $_.Name -match 'Venu|Garmin|Forerunner|fenix|vivo' } | Select-Object -First 1
if (-not $dev) { 'ERRORE: orologio non collegato via USB'; exit 1 }
$root = $dev.GetFolder.Items() | Select-Object -First 1
$garmin = $root.GetFolder.Items() | Where-Object { $_.Name -eq 'GARMIN' }
$apps = $garmin.GetFolder.Items() | Where-Object { $_.Name -eq 'Apps' }
$apps.GetFolder.CopyHere($env:PRG, 16 + 1024)
Start-Sleep 6
$name = Split-Path $env:PRG -Leaf
$f = $apps.GetFolder.Items() | Where-Object { $_.Name -eq $name }
if ($f) { "OK: $name copiato su " + $dev.Name + " (" + $f.ExtendedProperty('System.Size') + " byte). Scollega il cavo per installarlo." } else { 'ERRORE: copia non riuscita' ; exit 1 }
"""


def install(prg):
    env = dict(os.environ, PRG=prg)
    r = subprocess.run(["powershell", "-NoProfile", "-Command", INSTALL_PS], capture_output=True, text=True, env=env, timeout=90)
    return {"ok": r.returncode == 0, "log": (r.stdout + r.stderr).strip()}


_watch_cache = [0.0, None]


def status():
    """SDK / key / watch over USB, for the editor's status lights. The USB check is cached 8 s."""
    try:
        sdk = str(sdk_bin().parent.name)
    except RuntimeError:
        sdk = None
    if time.time() - _watch_cache[0] > 8:
        r = subprocess.run(["powershell", "-NoProfile", "-Command",
                            "(New-Object -ComObject Shell.Application).NameSpace(17).Items() | Where-Object { $_.Type -match 'portatile|portable' -and $_.Name -match 'Venu|Garmin|Forerunner|fenix|vivo' } | Select-Object -First 1 -ExpandProperty Name"],
                           capture_output=True, text=True, timeout=20)
        _watch_cache[:] = [time.time(), r.stdout.strip() or None]
    return {"sdk": sdk, "key": KEY.exists(), "watch": _watch_cache[1]}


def fetch(url, headers):
    if not re.match(r"^https?://", url):
        raise ValueError("Solo indirizzi http(s)")
    req = urllib.request.Request(url, headers={"User-Agent": "garmin-face-studio/1.0", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            body = r.read(20000).decode("utf-8", "replace")
            return {"ok": True, "status": r.status, "type": r.headers.get("Content-Type", ""), "body": body,
                    "https": url.startswith("https://")}
    except urllib.error.HTTPError as e:
        return {"ok": False, "status": e.code, "type": "", "body": e.read(2000).decode("utf-8", "replace"), "https": url.startswith("https://")}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(WEB), **kw)

    def log_message(self, *a):
        pass

    def send_json(self, obj, code=200):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path == "/api/status":
            return self.send_json(status())
        if self.path == "/api/projects":
            return self.send_json({"projects": sorted(p.stem for p in PROJECTS.glob("*.json")),
                                   "templates": sorted(p.stem for p in TEMPLATES.glob("*.json"))})
        m = re.match(r"^/api/(project|template)/([^/?]+)$", self.path)
        if m:
            name = urllib.parse.unquote(m.group(2))
            f = (PROJECTS if m.group(1) == "project" else TEMPLATES) / f"{name}.json"
            if not NAME_RE.match(name) or not f.exists():
                return self.send_json({"error": "non trovato"}, 404)
            return self.send_json(json.loads(f.read_text(encoding="utf-8")))
        return super().do_GET()

    def do_POST(self):
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            path = self.path
            if path == "/api/save":
                name = body["name"]
                if not NAME_RE.match(name):
                    raise ValueError("Nome file non valido (lettere, numeri, spazi, - e _)")
                PROJECTS.mkdir(exist_ok=True)
                (PROJECTS / f"{name}.json").write_text(json.dumps(body["project"], indent=1), encoding="utf-8")
                return self.send_json({"ok": True})
            if path == "/api/sprite":
                return self.send_json(sprites.convert_b64(body["b64"], body["filename"], body.get("cols", 32),
                                                          body.get("rows", 32), body.get("palette")))
            if path == "/api/generate":
                return self.send_json({"files": generator.generate(body["project"])})
            if path == "/api/build":
                return self.send_json(build(body["project"]))
            if path == "/api/simulate":
                return self.send_json(simulate(body["prg"], body.get("device", "venusq2")))
            if path == "/api/install":
                return self.send_json(install(body["prg"]))
            if path == "/api/fetch":
                return self.send_json(fetch(body["url"], body.get("headers")))
            return self.send_json({"error": "sconosciuto"}, 404)
        except generator.GenError as e:
            return self.send_json({"ok": False, "error": str(e), "log": "Errore nel progetto: " + str(e)}, 400)
        except Exception as e:  # report to the editor's console instead of dropping the connection
            return self.send_json({"ok": False, "error": f"{type(e).__name__}: {e}", "log": f"{type(e).__name__}: {e}"}, 500)


if __name__ == "__main__":
    PROJECTS.mkdir(exist_ok=True)
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = f"http://127.0.0.1:{PORT}/"
    print(f"Garmin Face Studio: {url}  (Ctrl+C per chiudere)")
    if "--no-browser" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    srv.serve_forever()
