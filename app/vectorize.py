"""Segmentasyon maskesi -> 3B sahne için duvar, kapı, pencere ve oda çokgenleri (metre)."""
import cv2
import numpy as np
from shapely.geometry import MultiPolygon, Polygon

BG, WALL, DOOR, WINDOW = 0, 1, 2, 3
DOOR_WIDTH_M = 0.9  # ölçü verilmezse ölçek, tipik kapı genişliğinden tahmin edilir


def _clean(mask):
    """Küçük kopuklukları kapatır, gürültü parçalarını atar."""
    L = max(mask.shape)
    k = max(3, int(L * 0.007) | 1)
    mask = mask.copy()
    for c in (DOOR, WINDOW):  # tipik boyutun çok altındaki kapı/pencere lekeleri gürültüdür
        n, lab, st, _ = cv2.connectedComponentsWithStats((mask == c).astype(np.uint8), connectivity=8)
        if n > 2:
            area = st[:, cv2.CC_STAT_AREA]
            small = area < 0.3 * np.median(area[1:][area[1:] > 20] if (area[1:] > 20).any() else area[1:])
            small[0] = False
            # İki ucu da duvara değen leke duvarı tamamlar, diğerleri silinir
            for i in np.where(small)[0]:
                x, y, w, h = st[i, :4]
                reg = lab == i
                mask[reg] = BG
                g = 3
                if w >= h:
                    ends = (mask[y:y + h, max(0, x - g):x], mask[y:y + h, x + w:x + w + g])
                else:
                    ends = (mask[max(0, y - g):y, x:x + w], mask[y + h:y + h + g, x:x + w])
                if all((e > 0).any() for e in ends):
                    mask[reg] = WALL
    solid = (mask > 0).astype(np.uint8)
    closed = cv2.morphologyEx(solid, cv2.MORPH_CLOSE, np.ones((k, k), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(closed, connectivity=8)
    keep = np.zeros(n, bool)
    keep[1:] = st[1:, cv2.CC_STAT_AREA] > (L * 0.02) ** 2
    # Ana yapıdan kopuk kısa parçalar çoğunlukla mobilyadır
    main = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])) if n > 1 else 0
    span = np.maximum(st[:, cv2.CC_STAT_WIDTH], st[:, cv2.CC_STAT_HEIGHT])
    keep &= (span > 0.2 * L) | (np.arange(n) == main)
    # Duvara bağlı olmayan kapı/pencere lekeleri gürültüdür
    wall_px = np.bincount(lab[mask == WALL], minlength=n)
    keep &= wall_px > 0.3 * st[:, cv2.CC_STAT_AREA]
    closed = keep[lab]
    out = np.where(closed, WALL, BG).astype(np.uint8)
    for c in (DOOR, WINDOW):
        out[(mask == c) & closed] = c
    return out


def _snap(pts, deg=12):
    """Yataya/dikeye yakın kenarları tam yatay/dikey yapar."""
    p = pts.astype(float).copy()
    n = len(p)
    for i in range(n):
        j = (i + 1) % n
        dx, dy = np.abs(pts[j] - pts[i])
        if dy <= np.tan(np.radians(deg)) * dx:
            p[i, 1] = p[j, 1] = (p[i, 1] + p[j, 1]) / 2
        elif dx <= np.tan(np.radians(deg)) * dy:
            p[i, 0] = p[j, 0] = (p[i, 0] + p[j, 0]) / 2
    return p


def _polygons(binary, eps, min_area):
    """İkili maskeyi delikli çokgenlere çevirir."""
    cs, hier = cv2.findContours(binary.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    if hier is None:
        return []

    def ring(c):
        a = cv2.approxPolyDP(c, eps, True)[:, 0, :]
        return _snap(a) if len(a) >= 3 else None

    out = []
    for i, c in enumerate(cs):
        if hier[0][i][3] != -1 or cv2.contourArea(c) < min_area:
            continue
        shell = ring(c)
        if shell is None:
            continue
        holes, j = [], hier[0][i][2]
        while j != -1:
            if cv2.contourArea(cs[j]) >= min_area:
                r = ring(cs[j])
                if r is not None:
                    holes.append(r)
            j = hier[0][j][0]
        g = Polygon(shell, holes).buffer(0)
        parts = g.geoms if isinstance(g, MultiPolygon) else [g]
        out += [q for q in parts if q.area >= min_area]
    return out


def _openings(mask, cls, min_len):
    """Kapı/pencere bölgelerini dikdörtgenlere çevirir. Dönen: [(köşeler, uzunluk, duvardan düşülecek alan)]"""
    n, lab, st, _ = cv2.connectedComponentsWithStats((mask == cls).astype(np.uint8), connectivity=8)
    res = []
    for i in range(1, n):
        x, y, w, h, a = st[i]
        if max(w, h) < min_len or a < min_len * 2:
            continue
        ys, xs = np.where(lab[y:y + h, x:x + w] == i)
        (cx, cy), (rw, rh), ang = cv2.minAreaRect(np.stack([xs + x, ys + y], 1).astype(np.float32))
        off = min(ang % 90, 90 - ang % 90)
        if off < 12:
            # Uzun yönde komşu duvar pikseline değer (arada boşluk kalmaz), kalınlıkta duvarla aynı hizada
            x0, y0, x1, y1 = x, y, x + w - 1, y + h - 1
            fill = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
            if w >= h:
                x0, x1 = x0 - 1.3, x1 + 1.3
            else:
                y0, y1 = y0 - 1.3, y1 + 1.3
            box = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], float)
            length = max(w, h)
        else:
            box = cv2.boxPoints(((cx, cy), (rw + 1, rh + 1), ang)).astype(float)
            length = max(rw, rh) + 1
            fill = np.round(box).astype(int)
        res.append((box, float(length), fill))
    return res


def vectorize(mask, meters_per_px=None):
    """meters_per_px verilirse o ölçek, verilmezse kapı genişliğinden tahmin kullanılır."""
    H, W = mask.shape
    L = max(H, W)
    m = _clean(mask)
    if not (m == WALL).any():
        raise ValueError("Bu görüntüde duvar bulunamadı. Daha net, tek katlı bir plan deneyin.")

    doors = _openings(m, DOOR, L * 0.012)
    windows = _openings(m, WINDOW, L * 0.012)
    if meters_per_px:
        scale, source = float(meters_per_px), "ölçü"
    elif len(doors) >= 2:
        scale, source = DOOR_WIDTH_M / float(np.median([d[1] for d in doors])), "kapı"
    else:
        ys, xs = np.where(m > 0)
        scale, source = 10.0 / float(max(np.ptp(xs), np.ptp(ys), 1)), "varsayılan"

    # Kabul edilen açıklıklar duvardan düşülür, elenen parçalar duvar sayılır
    holes = np.zeros_like(m)
    for _, _, fill in doors + windows:
        cv2.fillPoly(holes, [fill.astype(np.int32)], 1)
    solid = m > 0
    walls = _polygons(solid & (holes == 0), max(1.5, L * 0.003), L * 0.01)

    # Odalar: duvar/kapı/pencere ile tamamen çevrili boşluklar
    free = (~(solid | (holes > 0))).astype(np.uint8)
    padded = np.pad(free, 1, constant_values=1)
    n, lab, st, cen = cv2.connectedComponentsWithStats(padded, connectivity=4)
    rooms, outside = [], lab[0, 0]
    for i in range(1, n):
        area = st[i, cv2.CC_STAT_AREA] * scale ** 2
        if i == outside or area < 1.0:
            continue
        comp = (lab == i)[1:-1, 1:-1]
        ps = _polygons(comp, max(1.5, L * 0.003), L * 0.01)
        if not ps:
            continue
        g = max(ps, key=lambda q: q.area)
        c = g.representative_point()
        rooms.append({"polygon": g, "area": round(float(area), 1), "label": [c.x, c.y]})
    footprint = _polygons(lab[1:-1, 1:-1] != outside, max(1.5, L * 0.003), (L * 0.05) ** 2)

    ys, xs = np.where(solid)
    ox, oy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2

    def pt(p):
        return [round((p[0] - ox) * scale, 3), round((p[1] - oy) * scale, 3)]

    def poly(g):
        return {"outer": [pt(p) for p in g.exterior.coords[:-1]],
                "holes": [[pt(p) for p in r.coords[:-1]] for r in g.interiors]}

    rooms.sort(key=lambda r: -r["area"])
    return {
        "meters_per_px": scale, "scale_source": source,
        "origin_px": [float(ox), float(oy)],  # sahnenin (0, 0) noktası, maske pikseli olarak
        "size_m": [round(float(np.ptp(xs)) * scale, 1), round(float(np.ptp(ys)) * scale, 1)],
        "walls": [poly(g) for g in walls],
        "doors": [{"outer": [pt(p) for p in b], "width": round(l * scale, 2)} for b, l, _ in doors],
        "windows": [{"outer": [pt(p) for p in b], "width": round(l * scale, 2)} for b, l, _ in windows],
        "rooms": [{**poly(r["polygon"]), "area": r["area"], "label": pt(r["label"])} for r in rooms],
        "footprint": [poly(g) for g in footprint],
    }
