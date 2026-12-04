"""GIF / PNG / Lottie -> run-length sprite frames for the Studio.

A sprite is sampled on a cols x rows grid of "art pixels" (max 63x63) and mapped to a
4-colour palette: index 0 = "ink" (near-black), 1..3 = the other colours. Fully transparent
pixels are not drawn. Each run is packed in 3 bytes: x6 y6 w6 colour2.
"""
import base64, io, json
from PIL import Image, ImageSequence

MAX = 63


def _hex(c):
    return "#%02X%02X%02X" % tuple(c[:3])


def _rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def _lottie_grids(data, cols, rows):
    """Clawd-style Lottie: axis-aligned rects on a 50 px grid, opacity keyframes pick frames."""
    j = json.loads(data)
    groups = []
    for layer in reversed(j["layers"]):
        for g in layer.get("shapes", []):
            color, op, rects = None, None, []
            for it in g.get("it", []):
                if it["ty"] == "fl":
                    color = tuple(round(v * 255) for v in it["c"]["k"][:3]) + (255,)
                    op = it.get("o")
                elif it["ty"] == "sh":
                    v = it["ks"]["k"]["v"]
                    xs, ys = [q[0] for q in v], [q[1] for q in v]
                    rects.append((min(xs), min(ys), max(xs), max(ys)))
            if color and rects:
                groups.append((color, op, rects))

    def opacity(op, t):
        if not op or op.get("a", 0) == 0:
            return op["k"] if op else 100
        v = op["k"][0]["s"][0] if op["k"][0].get("s") else 0
        for kf in op["k"]:
            if t >= kf["t"] and kf.get("s"):
                v = kf["s"][0]
        return v

    tx, ty = groups[0][2][0][0] % 50, groups[0][2][0][1] % 50
    lx, ly = int(tx >= 25), int(ty >= 25)
    out = []
    for t in range(int(j["op"])):
        grid = [[None] * cols for _ in range(rows)]
        for color, op, rects in groups:
            if opacity(op, t) <= 50:
                continue
            for x1, y1, x2, y2 in rects:
                for r in range(round((y1 - ty) / 50) + ly, round((y2 - ty) / 50) + ly):
                    for c in range(round((x1 - tx) / 50) + lx, round((x2 - tx) / 50) + lx):
                        if 0 <= r < rows and 0 <= c < cols:
                            grid[r][c] = color
        out.append(grid)
    fr = j.get("fr", 12)
    return out, [round(1000 / fr)] * len(out)


def _image_grids(data, cols, rows):
    im = Image.open(io.BytesIO(data))
    grids, durs = [], []
    for fr in ImageSequence.Iterator(im):
        f = fr.convert("RGBA")
        sw, sh = f.size
        # sample cell centres (crisp for pixel art; block averaging would blur edges)
        grids.append([[f.getpixel((min(sw - 1, int((x + .5) * sw / cols)), min(sh - 1, int((y + .5) * sh / rows))))
                       for x in range(cols)] for y in range(rows)])
        durs.append(fr.info.get("duration") or im.info.get("duration") or 100)
    return grids, durs


def auto_palette(grids):
    """Ink + the 3 most common opaque non-dark colours."""
    count = {}
    for g in grids:
        for row in g:
            for px in row:
                if px and px[3] >= 128 and max(px[:3]) >= 40:
                    count[px[:3]] = count.get(px[:3], 0) + 1
    top = sorted(count, key=count.get, reverse=True)
    picked = []
    for c in top:  # skip near-duplicates of an already picked colour
        if all(sum((a - b) ** 2 for a, b in zip(c, p)) > 600 for p in picked):
            picked.append(c)
        if len(picked) == 3:
            break
    while len(picked) < 3:
        picked.append((139, 139, 139))
    return ["#2E2E2E"] + [_hex(c) for c in picked]


def _index(px, pal):
    if px is None or px[3] < 128:
        return -1
    if max(px[:3]) < 40:
        return 0
    d = [sum((a - b) ** 2 for a, b in zip(px[:3], c)) for c in pal[1:]]
    return d.index(min(d)) + 1


def _runs(grid):
    out = []
    for y, row in enumerate(grid):
        x = 0
        while x < len(row):
            c = row[x]
            if c >= 0:
                s = x
                while x < len(row) and row[x] == c:
                    x += 1
                v = (s << 14) | (y << 8) | ((x - s) << 2) | c
                out += [(v >> 16) & 255, (v >> 8) & 255, v & 255]
            else:
                x += 1
    return out


def convert(data, filename, cols, rows, palette=None):
    """Bytes of a .gif/.png/.json -> sprite dict (JSON-serialisable)."""
    cols, rows = max(1, min(MAX, int(cols))), max(1, min(MAX, int(rows)))
    if filename.lower().endswith(".json"):
        grids, durs = _lottie_grids(data, cols, rows)
    else:
        grids, durs = _image_grids(data, cols, rows)
    pal = palette or auto_palette(grids)
    rgb = [_rgb(h) for h in pal]
    idx = [[[_index(px, rgb) for px in row] for row in g] for g in grids]
    uniq, seq = [], []
    for g in idx:
        if g not in uniq:
            uniq.append(g)
        seq.append(uniq.index(g))
    frames = [_runs(g) for g in uniq]
    return {"cols": cols, "rows": rows, "palette": pal, "frames": frames, "seq": seq, "durs": durs,
            "bytes": sum(map(len, frames))}


def convert_b64(b64, filename, cols, rows, palette=None):
    return convert(base64.b64decode(b64), filename, cols, rows, palette)


if __name__ == "__main__":  # self-check on a tiny generated GIF
    a = Image.new("RGBA", (4, 2), (0, 0, 0, 0))
    a.putpixel((0, 0), (255, 0, 0, 255)); a.putpixel((1, 0), (255, 0, 0, 255)); a.putpixel((3, 1), (0, 0, 0, 255))
    b = a.copy(); b.putpixel((2, 1), (0, 255, 0, 255))
    buf = io.BytesIO(); a.save(buf, "GIF", save_all=True, append_images=[b], duration=80, transparency=0, disposal=2)
    s = convert(buf.getvalue(), "t.gif", 4, 2)
    assert len(s["frames"]) == 2 and s["seq"] == [0, 1], s
    v = (s["frames"][0][0] << 16) | (s["frames"][0][1] << 8) | s["frames"][0][2]
    assert (v >> 14, (v >> 8) & 63, (v >> 2) & 63) == (0, 0, 2), v
    print("ok", s["palette"], s["bytes"])
