"""Kat Planından 3B Ev - API ve arayüz.   Çalıştırma: python main.py"""
import base64
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles

from model import load_checkpoint, predict_mask
from vectorize import vectorize

ROOT = Path(__file__).parent
COLORS = np.array([[0, 0, 0], [23, 37, 43], [224, 112, 32], [36, 113, 214]], np.uint8)  # RGB
app = FastAPI(title="Kat Planından 3B Ev")
_cache = {}


def weights():
    """weights/ içindeki en yüksek doğrulama skorlu ağırlığı yükler (dosya değişirse yeniler)."""
    files = sorted((ROOT / "weights").glob("best_*.pt"))
    if not files:
        return None
    key = tuple((f.name, f.stat().st_mtime) for f in files)
    if _cache.get("key") != key:
        loaded = [load_checkpoint(f) for f in files]
        _cache.update(key=key, best=max(loaded, key=lambda t: t[1].get("val_miou", 0)))
    return _cache["best"]


def png64(rgba):
    ok, buf = cv2.imencode(".png", cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGRA))
    return "data:image/png;base64," + base64.b64encode(buf).decode()


def respond(mask, mpp, source):
    try:
        scene = vectorize(mask, mpp)
    except ValueError as e:
        raise HTTPException(422, str(e))
    overlay = np.dstack([COLORS[mask], np.where(mask > 0, 200, 0).astype(np.uint8)])
    return {"scene": scene, "overlay": png64(overlay),
            "mask_size": [mask.shape[1], mask.shape[0]], "source": source}


@app.get("/api/status")
def status():
    w = weights()
    return {"ready": w is not None, "arch": w[1]["arch"] if w else None,
            "val_miou": w[1].get("val_miou") if w else None}


@app.post("/api/analyze")
def analyze(file: UploadFile = File(...), meters_per_px: float | None = Form(None)):
    w = weights()
    if w is None:
        raise HTTPException(503, "Eğitilmiş model yok. best_*.pt dosyasını weights klasörüne koyun.")
    img = cv2.imdecode(np.frombuffer(file.file.read(), np.uint8), cv2.IMREAD_UNCHANGED)
    if img is None:
        raise HTTPException(400, "Görüntü açılamadı. PNG veya JPG yükleyin.")
    if img.dtype != np.uint8:
        img = (img / 257).astype(np.uint8)
    if img.ndim == 2:
        img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    elif img.shape[2] == 4:  # saydam zemin beyaz kabul edilir
        a = img[..., 3:].astype(np.float32) / 255
        img = (img[..., :3] * a + 255 * (1 - a)).astype(np.uint8)
    return respond(predict_mask(w[0], cv2.cvtColor(img, cv2.COLOR_BGR2RGB)), meters_per_px, "model")


@app.get("/api/sample")
def sample(meters_per_px: float | None = None):
    """Arayüzü modelsiz denemek için: elle hazırlanmış maske, model çıktısı DEĞİL."""
    mask = cv2.imread(str(ROOT / "static" / "ornek_maske.png"), cv2.IMREAD_GRAYSCALE)
    return respond(mask, meters_per_px, "örnek")


@app.middleware("http")
async def no_stale_cache(request, call_next):
    """Tarayıcı güncellenen arayüz dosyalarının eskisini göstermesin."""
    r = await call_next(request)
    r.headers["Cache-Control"] = "no-cache"
    return r


app.mount("/", StaticFiles(directory=ROOT / "static", html=True))

def open_browser():
    """Sunucu yanıt vermeye başlayınca tarayıcıyı açar."""
    import time
    import webbrowser
    from urllib.request import urlopen
    for _ in range(120):
        try:
            urlopen("http://127.0.0.1:8000/", timeout=2).close()
            webbrowser.open("http://localhost:8000")
            return
        except OSError:
            time.sleep(0.5)


if __name__ == "__main__":
    import threading
    import uvicorn
    print("\n  Adres: http://localhost:8000   (kapatmak için bu pencereyi kapat)\n")
    threading.Thread(target=open_browser, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=8000)
