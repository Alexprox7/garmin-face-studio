"""Studio project (JSON) -> complete Connect IQ watch-face project (Monkey C).

The editor and this generator share one model, so what the editor previews is what the watch
draws. See studio/README.md for the project format.
"""
import json, re, uuid
from pathlib import Path

FONTS = {"xtiny": "FONT_XTINY", "tiny": "FONT_TINY", "small": "FONT_SMALL", "medium": "FONT_MEDIUM",
         "large": "FONT_LARGE", "numMild": "FONT_NUMBER_MILD", "numMedium": "FONT_NUMBER_MEDIUM",
         "numHot": "FONT_NUMBER_HOT", "numThaiHot": "FONT_NUMBER_THAI_HOT"}

# built-in variables: name -> Monkey C expression (evaluated once per screen update)
BUILTINS = {
    "time.hour": "clock.hour", "time.min": "clock.min", "time.sec": "clock.sec",
    "date.dow": "gi.day_of_week", "date.day": "gi.day", "date.month": "gi.month", "date.year": "gi.year",
    "act.steps": "act.steps", "act.stepGoal": "act.stepGoal", "act.calories": "act.calories",
    "act.moveBar": "act.moveBarLevel", "act.floors": "act.floorsClimbed",
    "hr": "heartRate()", "battery": "System.getSystemStats().battery.toNumber()",
    "bodyBattery": "latest(true)", "stress": "latest(false)",
    "notifications": "ds.notificationCount", "phone": "(ds.phoneConnected ? 1 : 0)", "now": "now",
    "awake": "(_asleep ? 0 : 1)",
}
VAR_RE = re.compile(r"\{([A-Za-z0-9_.]+)(?:\|([A-Za-z0-9]+))?\}")
FILTERS = {"", "02", "0", "1", "2", "upper", "countdown", "ago", "time", "day"}
OPS = {"==", "!=", ">", ">=", "<", "<=", "within", "missing", "present"}


class GenError(Exception):
    pass


def col(h):
    h = (h or "#000000").lstrip("#")
    if not re.fullmatch(r"[0-9A-Fa-f]{6}", h):
        raise GenError(f"colore non valido: #{h}")
    return "0x" + h.upper()


def sid(s):
    """Safe identifier."""
    s = re.sub(r"[^A-Za-z0-9_]", "_", str(s))
    return s if re.match(r"[A-Za-z_]", s) else "_" + s


def mstr(s):
    return '"' + str(s).replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ") + '"'


def num_lit(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return str(int(f)) if f == int(f) else repr(f)


class Gen:
    def __init__(self, p):
        self.p = p
        self.vars = {}  # var name -> local identifier
        self.sources = {s["id"]: s for s in p.get("sources", [])}
        self.scen_ids = [s["id"] for s in p.get("scenarios", [])]

    # ---- variables ----
    def var(self, name):
        if name not in self.vars:
            if name not in BUILTINS:
                parts = name.split(".")
                if not (len(parts) == 3 and parts[0] == "web" and parts[1] in self.sources):
                    raise GenError(f"variabile sconosciuta: {name}")
                fields = [f["name"] for f in self.sources[parts[1]].get("fields", [])] + ["_at"]
                if parts[2] not in fields:
                    raise GenError(f"campo sconosciuto: {name}")
            self.vars[name] = "V_" + sid(name.replace(".", "_"))
        return self.vars[name]

    def is_var(self, name):
        if not isinstance(name, str) or num_lit(name) is not None:
            return False
        if name in BUILTINS:
            return True
        parts = name.split(".")
        return len(parts) == 3 and parts[0] == "web" and parts[1] in self.sources

    def var_expr(self, name):
        if name in BUILTINS:
            return BUILTINS[name]
        _, src, field = name.split(".")
        if field == "_at":
            return f'Application.Storage.getValue("t_{sid(src)}")'
        return f'wget(W_{sid(src)}, {mstr(field)})'

    def cond(self, c):
        v = self.var(c["var"])
        op, val = c.get("op", "=="), c.get("value", "")
        if op not in OPS:
            raise GenError(f"operatore non valido: {op}")
        if self.is_var(val) and op not in ("missing", "present", "within"):  # compare two data, e.g. steps >= step goal
            r = self.var(val)
            return f"(num({v}) != null && num({r}) != null && num({v}) {op} num({r}))"
        n = num_lit(val)
        if op == "missing":
            return f"({v} == null)"
        if op == "present":
            return f"({v} != null)"
        if op == "within":
            return f"(num({v}) != null && now - num({v}) <= {n or 0})"
        if n is None:  # text comparison
            eq = f'({v} != null && {v}.toString().equals({mstr(val)}))'
            return eq if op == "==" else f"(!{eq})" if op == "!=" else "false"
        return f"(num({v}) != null && num({v}) {op} {n})"

    def text(self, tpl):
        parts, last = [], 0
        for m in VAR_RE.finditer(tpl):
            if m.start() > last:
                parts.append(mstr(tpl[last:m.start()]))
            f = m.group(2) or ""
            if f not in FILTERS:
                raise GenError(f"filtro sconosciuto: {f}")
            parts.append(f"fmt({self.var(m.group(1))}, {mstr(f)}, now)")
            last = m.end()
        if last < len(tpl) or not parts:
            parts.append(mstr(tpl[last:]))
        return " + ".join(parts) if parts[0].startswith('"') else '"" + ' + " + ".join(parts)

    # ---- elements ----
    def element(self, e):
        t = e["type"]
        x, y, w, h = (int(e.get(k, 0)) for k in ("x", "y", "w", "h"))
        X, Y = f"{x} + sx", f"{y} + sy"
        L = []
        if t == "text":
            j = e.get("justify", "left")
            ax = {"left": x, "center": x + w // 2, "right": x + w}.get(j, x)
            jj = {"left": "TEXT_JUSTIFY_LEFT", "center": "TEXT_JUSTIFY_CENTER", "right": "TEXT_JUSTIFY_RIGHT"}.get(j)
            L.append(f"dc.setColor({col(e.get('color'))}, Graphics.COLOR_TRANSPARENT);")
            L.append(f"dc.drawText({ax} + sx, {Y}, Graphics.{FONTS.get(e.get('font'), 'FONT_XTINY')}, {self.text(e.get('text', ''))}, Graphics.{jj});")
        elif t == "pixeltime":
            s = int(e.get("scale", 8))
            if e.get("glow"):
                L.append(f"pixelTime(dc, clock, {s}, {x} + sx + {max(1, s // 4)}, {y} + sy + {max(1, s // 4)}, {col(e['glow'])}, colon);")
            L.append(f"pixelTime(dc, clock, {s}, {X}, {Y}, {col(e.get('color'))}, colon);")
        elif t == "bar":
            v = self.var(e["var"])
            warn = num_lit(e.get("warnAt"))
            mx = e.get("max", 100)
            mx = f"num({self.var(mx)})" if self.is_var(mx) else (num_lit(mx) or 100)
            L.append(f"bar(dc, {X}, {Y}, {w}, {h}, num({v}), {mx}, {int(e.get('segments', 0))}, "
                     f"{col(e.get('color'))}, {col(e.get('bg', '#2A2A2A'))}, {warn if warn is not None else 'null'}, "
                     f"{col(e.get('warnColor', '#E5484D'))}, {int(e.get('radius', 0))});")
        elif t in ("rect", "panel"):
            r, pen = int(e.get("radius", 0)), max(1, int(e.get("pen", 2)))
            L.append(f"dc.setColor({col(e.get('color'))}, Graphics.COLOR_TRANSPARENT);")
            if t == "rect" and e.get("fill", True):
                L.append(f"dc.fillRoundedRectangle({X}, {Y}, {w}, {h}, {r});" if r else f"dc.fillRectangle({X}, {Y}, {w}, {h});")
            else:
                L.append(f"dc.setPenWidth({pen});")
                L.append(f"dc.drawRoundedRectangle({X}, {Y}, {w}, {h}, {r});" if r else f"dc.drawRectangle({X}, {Y}, {w}, {h});")
                L.append("dc.setPenWidth(1);")
            if t == "panel" and e.get("title"):
                font = FONTS.get(e.get("font"), "FONT_XTINY")
                L.append(f"var tw{sid(e['id'])} = dc.getTextWidthInPixels({self.text(e['title'])}, Graphics.{font}) + 12;")
                L.append(f"dc.fillRectangle({x + 10} + sx, {y} + sy - 4, tw{sid(e['id'])}, dc.getFontHeight(Graphics.{font}) - 8);")
                L.append(f"dc.setColor({col(e.get('titleColor', '#000000'))}, Graphics.COLOR_TRANSPARENT);")
                L.append(f"dc.drawText({x + 16} + sx, {y} + sy - 12, Graphics.{font}, {self.text(e['title'])}, Graphics.TEXT_JUSTIFY_LEFT);")
        elif t == "sprite":
            anims = [a for a in e.get("anims", []) if a in self.p.get("sprites", {})]
            if not anims:
                return []
            s = int(e.get("scale", 4))
            if len(anims) == 1:
                L.append(self.sprite_call(anims[0], X, Y, s))
            else:
                L.append(f"var k{sid(e['id'])} = _wake % {len(anims)};")
                for i, a in enumerate(anims):
                    L.append(("if" if i == 0 else "} else if") + f" (k{sid(e['id'])} == {i}) {{")
                    L.append("    " + self.sprite_call(a, X, Y, s))
                L.append("}")
        elif t == "scanlines":
            L.append(f"scanlines(dc, {X}, {Y}, {w}, {h}, {max(2, int(e.get('step', 3)))}, {col(e.get('color', '#000000'))});")
        else:
            raise GenError(f"tipo sconosciuto: {t}")
        return L

    def sprite_call(self, a, X, Y, s):
        n = "StudioFrames.S_" + sid(a)
        return f"sprite(dc, {n}, {n}_OFFS, {n}_SEQ, {n}_PAL, {X}, {Y}, {s});"

    def visible(self, e):
        conds = []
        sc = [s for s in e.get("scenarios", []) if s in self.scen_ids]
        if sc:
            conds.append("(" + " || ".join(f"sc == {self.scen_ids.index(s)}" for s in sc) + ")")
        show = e.get("show", "awake")
        if show == "awake":
            conds.append("!_asleep")
        elif show == "aod":
            conds.append("_asleep")
        if int(e.get("blinkMs", 0)) > 0:
            conds.append(f"(_tick * TICK / {int(e['blinkMs'])}) % 2 == 0")
        return " && ".join(conds) or "true"

    # ---- files ----
    def view(self):
        p = self.p
        body = []
        for e in p.get("elements", []):
            if e.get("hidden"):
                continue
            lines = self.element(e)
            if lines:
                body.append(f"        // {e.get('name', e['type'])}")
                body.append(f"        if ({self.visible(e)}) {{")
                body += ["            " + l for l in lines]
                body.append("        }")
        scen = []
        for i, s in enumerate(p.get("scenarios", [])):
            when = [self.cond(c) for c in s.get("when", [])]
            if when:
                join = " || " if s.get("mode") == "any" else " && "
                scen.append(("if" if not scen else "} else if") + f" ({join.join(when)}) {{ // {s.get('name', s['id'])}")
                scen.append(f"    sc = {i};")
        if scen:
            scen.append("}")
        default = next((i for i, s in enumerate(p.get("scenarios", [])) if not s.get("when")), -1)
        locals_ = []
        for src in self.sources:
            locals_.append(f'var W_{sid(src)} = Application.Storage.getValue("w_{sid(src)}");')
        for name, ident in self.vars.items():
            locals_.append(f"var {ident} = {self.var_expr(name)};")
        anim = any(e["type"] == "sprite" or int(e.get("blinkMs", 0)) > 0 or (e["type"] == "pixeltime" and e.get("colonBlink"))
                   for e in p.get("elements", []))
        return TEMPLATE_VIEW.format(
            GLANCE="false" if p.get("animTrigger") == "show" else "true", ONCE="true" if p.get("animOnce") else "false",
            ANIMLEN=self.anim_len(),
            BG=col(p.get("background", "#000000")), TICK=int(p.get("tickMs", 90)), ANIM="true" if anim else "false",
            SHIFT="true" if p.get("aodShift", True) else "false",
            LOCALS="\n".join("        " + l for l in locals_), DEFAULT=default,
            SCEN="\n".join("        " + l for l in scen), BODY="\n".join(body),
            COLONBLINK="true" if any(e.get("colonBlink") for e in p.get("elements", []) if e["type"] == "pixeltime") else "false")

    def seq(self, s):
        """A sprite's frame sequence in timer ticks (GIF frame times rounded to the tick)."""
        tick = max(20, int(self.p.get("tickMs", 90)))
        out = []
        for i, d in zip(s["seq"], s.get("durs", [tick] * len(s["seq"]))):
            out += [i] * max(1, round(d / tick))
        return out

    def anim_len(self):
        """Ticks for one full play of the longest animation used (3 s if only blinking)."""
        used = {a for e in self.p.get("elements", []) if e["type"] == "sprite" for a in e.get("anims", [])}
        lens = [len(self.seq(s)) for n, s in self.p.get("sprites", {}).items() if n in used]
        return max(lens) if lens else max(1, 3000 // max(20, int(self.p.get("tickMs", 90))))

    def frames(self):
        out = ["// Generated by Garmin Face Studio - do not edit.", "module StudioFrames {"]
        for name, s in self.p.get("sprites", {}).items():
            n = "S_" + sid(name)
            offs, data = [], []
            for f in s["frames"]:
                offs.append(len(data))
                data += f
            offs.append(len(data))
            seq = self.seq(s)
            out.append(f"    const {n}_OFFS = {offs};")
            out.append(f"    const {n}_SEQ = {seq};")
            out.append(f"    const {n}_PAL = [{', '.join(col(c) for c in s['palette'])}];")
            out.append(f"    const {n} = [{','.join(map(str, data)) or '0'}]b;")
        out.append("}")
        return "\n".join(out) + "\n"

    def app(self):
        srcs = list(self.sources.values())
        if not srcs:
            return TEMPLATE_APP_PLAIN
        ids = [sid(s["id"]) for s in srcs]
        urls = [s["url"] for s in srcs]
        for u in urls:
            if not u.startswith("https://"):
                raise GenError(f"Garmin accetta solo indirizzi https: {u}")
        js = [s.get("format", "csv") == "json" for s in srcs]
        paths = [[[int(k) if k.isdigit() else k for k in f.get("path", f["name"]).split(".")] for f in s.get("fields", [])]
                 if s.get("format") == "json" else [] for s in srcs]
        names = [[f["name"] for f in s.get("fields", [])] for s in srcs]
        heads = [s.get("headers") or {} for s in srcs]
        csv = []
        for s in srcs:
            if s.get("format", "csv") != "csv":
                continue
            csv.append(f'if (k.equals("{sid(s["id"])}")) {{ return parseCsv(v, {mstr(s.get("prefix", ""))}, {mstr(s.get("sep", ",") or ",")}, {json.dumps(names[srcs.index(s)])}); }}')
        return TEMPLATE_APP_WEB.format(
            IDS=json.dumps(ids), URLS="[" + ", ".join(mstr(u) for u in urls) + "]", JSONS=json.dumps(js).lower(),
            PATHS=mc_lit(paths), NAMES=json.dumps(names),
            HEADERS="[" + ", ".join("{" + ", ".join(f"{mstr(k)} => {mstr(v)}" for k, v in h.items()) + "}" for h in heads) + "]",
            CSV="\n        ".join(csv) or "")

    def manifest(self):
        perms = ["SensorHistory"] + (["Background", "Communications"] if self.sources else [])
        return TEMPLATE_MANIFEST.format(ID=self.p.get("appId") or str(uuid.uuid4()), DEVICE=self.p.get("device", "venusq2"),
                                        PERMS="\n".join(f'            <iq:uses-permission id="{x}"/>' for x in perms))


def mc_lit(v):
    if isinstance(v, list):
        return "[" + ", ".join(mc_lit(x) for x in v) + "]"
    if isinstance(v, str):
        return mstr(v)
    return str(v)


def generate(project):
    """-> {relative path: text} for a complete Connect IQ project."""
    g = Gen(project)
    view = g.view()  # first: collects variables
    files = {
        "manifest.xml": g.manifest(),
        "monkey.jungle": "project.manifest = manifest.xml\n",
        "resources/strings/strings.xml": f"<strings>\n    <string id=\"AppName\">{xml_escape(project.get('name', 'Studio Face'))}</string>\n</strings>\n",
        "resources/drawables/drawables.xml": '<drawables>\n    <bitmap id="LauncherIcon" filename="launcher_icon.png" />\n</drawables>\n',
        "source/StudioApp.mc": g.app(),
        "source/StudioView.mc": view,
        "source/StudioFrames.mc": g.frames(),
    }
    return files


def xml_escape(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def write(project, out_dir):
    out = Path(out_dir)
    for rel, text in generate(project).items():
        f = out / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(text, encoding="utf-8")
    icon = out / "resources/drawables/launcher_icon.png"
    if not icon.exists():
        make_icon(project, icon)
    return out


def make_icon(project, path):
    from PIL import Image, ImageDraw
    els = project.get("elements", [])
    c = next((e.get("color") for e in els if e.get("color")), "#FFFFFF")
    im = Image.new("RGBA", (40, 40), (0, 0, 0, 255))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([2, 2, 37, 37], 8, outline=c, width=3)
    d.text((12, 12), (project.get("name") or "S")[:2].upper(), fill=c)
    im.save(path)


TEMPLATE_MANIFEST = """<?xml version="1.0"?>
<iq:manifest version="3" xmlns:iq="http://www.garmin.com/xml/connectiq">
    <iq:application id="{ID}" type="watchface" name="@Strings.AppName" entry="StudioApp" launcherIcon="@Drawables.LauncherIcon" minApiLevel="3.2.0">
        <iq:products>
            <iq:product id="{DEVICE}"/>
        </iq:products>
        <iq:permissions>
{PERMS}
        </iq:permissions>
        <iq:languages/>
        <iq:barrels/>
    </iq:application>
</iq:manifest>
"""

TEMPLATE_APP_PLAIN = """// Generated by Garmin Face Studio - do not edit.
import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

class StudioApp extends Application.AppBase {
    function initialize() { AppBase.initialize(); }
    function getInitialView() { return [new StudioView()]; }
}
"""

TEMPLATE_APP_WEB = """// Generated by Garmin Face Studio - do not edit.
import Toybox.Application;
import Toybox.Background;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

(:background)
class StudioApp extends Application.AppBase {{
    function initialize() {{ AppBase.initialize(); }}

    function getInitialView() {{
        Background.registerForTemporalEvent(new Time.Duration(5 * 60)); // platform minimum
        return [new StudioView()];
    }}

    function getServiceDelegate() {{ return [new StudioService()]; }}

    function onBackgroundData(data) {{
        if (!(data instanceof Dictionary)) {{ return; }}
        var keys = data.keys();
        for (var i = 0; i < keys.size(); i++) {{
            var v = data[keys[i]];
            if (v instanceof String) {{ v = parseSource(keys[i], v); }}
            if (v != null) {{
                Application.Storage.setValue("w_" + keys[i], v);
                Application.Storage.setValue("t_" + keys[i], Time.now().value());
            }}
        }}
        WatchUi.requestUpdate();
    }}

    function parseSource(k, v) {{
        {CSV}
        return null;
    }}

    // "<prefix>a,b,c" -> {{name: value}}; numbers become numbers
    function parseCsv(s, prefix, sep, names) {{
        var nl = s.find("\\n");
        if (nl != null) {{ s = s.substring(0, nl); }}
        if (prefix.length() > 0) {{
            if (s.length() < prefix.length() || !s.substring(0, prefix.length()).equals(prefix)) {{ return null; }}
            s = s.substring(prefix.length(), s.length());
        }}
        var out = {{}};
        for (var i = 0; i < names.size(); i++) {{
            var j = s.find(sep);
            var part = j == null ? s : s.substring(0, j);
            var n = part.find(".") != null ? part.toFloat() : part.toNumber();
            out[names[i]] = n != null ? n : part;
            if (j == null) {{ break; }}
            s = s.substring(j + sep.length(), s.length());
        }}
        return out;
    }}
}}

// Fetches every web source in turn, every 5 minutes, through the phone.
(:background)
class StudioService extends System.ServiceDelegate {{
    const IDS = {IDS};
    const URLS = {URLS};
    const JSONS = {JSONS};
    const PATHS = {PATHS};
    const NAMES = {NAMES};
    var _i = 0;
    var _out = {{}};

    function initialize() {{ ServiceDelegate.initialize(); }}

    function onTemporalEvent() {{
        _i = 0;
        _out = {{}};
        next();
    }}

    function next() {{
        if (_i >= URLS.size()) {{
            Background.exit(_out);
            return;
        }}
        var headers = {HEADERS};
        Communications.makeWebRequest(URLS[_i], null,
            {{:method => Communications.HTTP_REQUEST_METHOD_GET, :headers => headers[_i],
             :responseType => JSONS[_i] ? Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON : Communications.HTTP_RESPONSE_CONTENT_TYPE_TEXT_PLAIN}},
            method(:onResponse));
    }}

    function onResponse(code, data) {{
        if (code == 200 && data != null) {{
            if (data instanceof Dictionary) {{
                var r = {{}};
                for (var j = 0; j < PATHS[_i].size(); j++) {{
                    var v = data;
                    var path = PATHS[_i][j];
                    for (var k = 0; k < path.size() && v != null; k++) {{
                        v = (v instanceof Dictionary) ? v[path[k]] : (v instanceof Array && path[k] instanceof Number && path[k] < v.size()) ? v[path[k]] : null;
                    }}
                    r[NAMES[_i][j]] = (v instanceof Dictionary || v instanceof Array) ? null : v;
                }}
                _out[IDS[_i]] = r;
            }} else if (data instanceof String) {{
                _out[IDS[_i]] = data.length() > 1000 ? data.substring(0, 1000) : data;
            }}
        }}
        _i++;
        next();
    }}
}}
"""

TEMPLATE_VIEW = """// Generated by Garmin Face Studio - do not edit.
import Toybox.Activity;
import Toybox.ActivityMonitor;
import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.SensorHistory;
import Toybox.System;
import Toybox.Time;
import Toybox.Time.Gregorian;
import Toybox.Timer;
import Toybox.WatchUi;

const TICK = {TICK};
const GLANCE = {GLANCE}; // true: animations restart at every wrist raise; false: only when you come back to the face
const ONCE = {ONCE};     // true: play once, then stop the timer (saves CPU)
const ANIMLEN = {ANIMLEN};
const DIGITS = [0x0E,0x11,0x13,0x15,0x19,0x11,0x0E, 0x04,0x0C,0x04,0x04,0x04,0x04,0x0E, 0x0E,0x11,0x01,0x02,0x04,0x08,0x1F,
    0x1F,0x02,0x04,0x02,0x01,0x11,0x0E, 0x02,0x06,0x0A,0x12,0x1F,0x02,0x02, 0x1F,0x10,0x1E,0x01,0x01,0x11,0x0E,
    0x06,0x08,0x10,0x1E,0x11,0x11,0x0E, 0x1F,0x01,0x02,0x04,0x08,0x08,0x08, 0x0E,0x11,0x11,0x0E,0x11,0x11,0x0E,
    0x0E,0x11,0x11,0x0F,0x01,0x02,0x0C];

class StudioView extends WatchUi.WatchFace {{
    var _timer = null;
    var _tick = 0;
    var _wake = 0;
    var _asleep = false;

    function initialize() {{ WatchFace.initialize(); }}

    // animation only while awake (~10 s after a wrist turn): the platform allows nothing more
    function onShow() {{ _tick = 0; _wake++; startAnim(); }}
    function onHide() {{ stopAnim(); }}
    function onExitSleep() {{
        _asleep = false;
        if (GLANCE) {{ _tick = 0; _wake++; startAnim(); }} else {{ WatchUi.requestUpdate(); }}
    }}
    function onEnterSleep() {{ _asleep = true; stopAnim(); WatchUi.requestUpdate(); }}

    function startAnim() {{
        if ({ANIM} && _timer == null && !_asleep) {{
            _timer = new Timer.Timer();
            _timer.start(method(:onTick), TICK, true);
        }}
    }}

    function stopAnim() {{
        if (_timer != null) {{ _timer.stop(); _timer = null; }}
    }}

    function onTick() {{
        _tick++;
        if (ONCE && _tick >= ANIMLEN) {{ stopAnim(); }}
        WatchUi.requestUpdate();
    }}

    function onUpdate(dc) {{
        dc.setColor({BG}, {BG});
        dc.clear();
        var clock = System.getClockTime();
        var now = Time.now().value();
        var gi = Gregorian.info(Time.now(), Time.FORMAT_MEDIUM);
        var act = ActivityMonitor.getInfo();
        var ds = System.getDeviceSettings();
        var colon = !{COLONBLINK} || _asleep || (_tick * TICK / 500) % 2 == 0;
        var sx = 0;
        var sy = 0;
        if (_asleep && {SHIFT}) {{ // move the always-on image every minute against AMOLED burn-in
            sx = (clock.min % 5 - 2) * 4;
            sy = (clock.min % 3 - 1) * 6;
        }}
{LOCALS}
        var sc = {DEFAULT};
{SCEN}
{BODY}
    }}

    // ---- helpers ----
    function num(v) {{
        return (v instanceof Number || v instanceof Float || v instanceof Long || v instanceof Double) ? v : null;
    }}

    function wget(d, k) {{
        return (d instanceof Dictionary) ? d[k] : null;
    }}

    function heartRate() {{
        var a = Activity.getActivityInfo();
        if (a != null && a.currentHeartRate != null) {{ return a.currentHeartRate; }}
        var s = ActivityMonitor.getHeartRateHistory(1, true).next();
        return (s != null && s.heartRate != null && s.heartRate != ActivityMonitor.INVALID_HR_SAMPLE) ? s.heartRate : null;
    }}

    function latest(bb) {{
        var it = null;
        if (bb && (SensorHistory has :getBodyBatteryHistory)) {{ it = SensorHistory.getBodyBatteryHistory({{:period => 1}}); }}
        else if (!bb && (SensorHistory has :getStressHistory)) {{ it = SensorHistory.getStressHistory({{:period => 1}}); }}
        var s = it == null ? null : it.next();
        return (s != null && s.data != null) ? s.data.toNumber() : null;
    }}

    function fmt(v, f, now) {{
        if (v == null) {{ return "--"; }}
        if (f.equals("upper")) {{ return v.toString().toUpper(); }}
        if (num(v) == null) {{ return v.toString(); }}
        if (f.equals("")) {{ return (v instanceof Float || v instanceof Double) ? v.format("%.0f") : v.toString(); }}
        if (f.equals("02")) {{ return v.toNumber().format("%02d"); }}
        if (f.equals("0")) {{ return v.toFloat().format("%.0f"); }}
        if (f.equals("1")) {{ return v.toFloat().format("%.1f"); }}
        if (f.equals("2")) {{ return v.toFloat().format("%.2f"); }}
        if (f.equals("countdown")) {{ return dur(v.toNumber() - now); }}
        if (f.equals("ago")) {{ return dur(now - v.toNumber()); }}
        var g = Gregorian.info(new Time.Moment(v.toNumber()), Time.FORMAT_MEDIUM);
        if (f.equals("time")) {{ return g.hour.format("%02d") + ":" + g.min.format("%02d"); }}
        if (f.equals("day")) {{ return g.day_of_week.toString(); }}
        return v.toString();
    }}

    function dur(s) {{
        if (s < 0) {{ s = 0; }}
        var m = s / 60;
        return m >= 60 ? (m / 60) + "h" + (m % 60).format("%02d") : m + "m";
    }}

    function bar(dc, x, y, w, h, v, max, segs, fg, bg, warnAt, warnColor, r) {{
        if (max == null || max == 0) {{ max = 100; }}
        var pct = v == null ? 0.0 : v.toFloat() / max;
        if (pct < 0) {{ pct = 0.0; }}
        if (pct > 1) {{ pct = 1.0; }}
        var c = (warnAt != null && v != null && v >= warnAt) ? warnColor : fg;
        if (segs > 0) {{
            var gap = 3;
            var sw = (w - (segs - 1) * gap) / segs;
            var lit = (pct * segs + 0.5).toNumber();
            for (var i = 0; i < segs; i++) {{
                dc.setColor(i < lit ? c : bg, Graphics.COLOR_TRANSPARENT);
                dc.fillRectangle(x + i * (sw + gap), y, sw, h);
            }}
            return;
        }}
        dc.setColor(bg, Graphics.COLOR_TRANSPARENT);
        if (r > 0) {{ dc.fillRoundedRectangle(x, y, w, h, r); }} else {{ dc.fillRectangle(x, y, w, h); }}
        var fw = (w * pct).toNumber();
        if (fw > 0) {{
            if (fw < 2 * r) {{ fw = 2 * r; }}
            dc.setColor(c, Graphics.COLOR_TRANSPARENT);
            if (r > 0) {{ dc.fillRoundedRectangle(x, y, fw, h, r); }} else {{ dc.fillRectangle(x, y, fw, h); }}
        }}
    }}

    function scanlines(dc, x, y, w, h, step, c) {{
        dc.setColor(c, Graphics.COLOR_TRANSPARENT);
        for (var yy = y; yy < y + h; yy += step) {{ dc.drawLine(x, yy, x + w, yy); }}
    }}

    function sprite(dc, data, offs, seq, pal, ox, oy, s) {{
        var f = seq[_tick % seq.size()];
        var color = -1;
        for (var i = offs[f]; i < offs[f + 1]; i += 3) {{
            var v = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]; // x6 y6 w6 colour2
            var c = pal[v & 3];
            if (c != color) {{ dc.setColor(c, Graphics.COLOR_TRANSPARENT); color = c; }}
            dc.fillRectangle(ox + (v >> 14) * s, oy + ((v >> 8) & 63) * s, ((v >> 2) & 63) * s, s);
        }}
    }}

    // HH:MM in a 5x7 pixel font, 25*s wide and 7*s tall
    function pixelTime(dc, clock, s, x, y, color, colon) {{
        var hh = clock.hour;
        if (!System.getDeviceSettings().is24Hour) {{ hh = hh % 12 == 0 ? 12 : hh % 12; }}
        var ds = [hh / 10, hh % 10, clock.min / 10, clock.min % 10];
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        var cx = x;
        for (var i = 0; i < 4; i++) {{
            for (var r = 0; r < 7; r++) {{
                var bits = DIGITS[ds[i] * 7 + r];
                var c = 0;
                while (c < 5) {{
                    if ((bits & (0x10 >> c)) != 0) {{
                        var st = c;
                        while (c < 5 && (bits & (0x10 >> c)) != 0) {{ c++; }}
                        dc.fillRectangle(cx + st * s, y + r * s, (c - st) * s, s);
                    }} else {{ c++; }}
                }}
            }}
            cx += 6 * s;
            if (i == 1) {{
                if (colon) {{
                    dc.fillRectangle(cx, y + 2 * s, s, s);
                    dc.fillRectangle(cx, y + 4 * s, s, s);
                }}
                cx += 2 * s;
            }}
        }}
    }}
}}
"""

if __name__ == "__main__":
    import sys
    proj = json.load(open(sys.argv[1], encoding="utf-8"))
    print(write(proj, sys.argv[2]))
