"""Model tanımları ve tahmin. Eğitim notebook'undaki mimarilerle birebir aynıdır."""
import cv2
import numpy as np
import torch
import torch.nn as nn

CLASSES = ["arka plan", "duvar", "kapı", "pencere"]
SIZE = 512


def conv_block(i, o):
    return nn.Sequential(
        nn.Conv2d(i, o, 3, padding=1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True),
        nn.Conv2d(o, o, 3, padding=1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True))


class UNet(nn.Module):
    """Sıfırdan eğitilen U-Net (önceden eğitilmiş ağırlık yok)."""

    def __init__(self, n_classes=4, b=32):
        super().__init__()
        c = [b, b * 2, b * 4, b * 8, b * 16]
        self.enc = nn.ModuleList([conv_block(3 if k == 0 else c[k - 1], c[k]) for k in range(5)])
        self.pool = nn.MaxPool2d(2)
        # ConvTranspose yerine upsample + conv: dama tahtası deseni oluşmaz
        self.up = nn.ModuleList([nn.Sequential(
            nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False),
            nn.Conv2d(c[k], c[k - 1], 3, padding=1)) for k in range(4, 0, -1)])
        self.dec = nn.ModuleList([conv_block(c[k - 1] * 2, c[k - 1]) for k in range(4, 0, -1)])
        self.head = nn.Conv2d(b, n_classes, 1)

    def forward(self, x):
        skips = []
        for k, e in enumerate(self.enc):
            x = e(x if k == 0 else self.pool(x))
            skips.append(x)
        for k in range(4):
            x = self.dec[k](torch.cat([self.up[k](x), skips[3 - k]], 1))
        return self.head(x)


def build_model(name, pretrained=False):
    if name == "unet":
        return UNet()
    if name == "resnet34":
        import segmentation_models_pytorch as smp
        return smp.Unet("resnet34", encoder_weights="imagenet" if pretrained else None,
                        in_channels=3, classes=4)
    raise ValueError(f"Bilinmeyen model: {name}")


MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)


def letterbox(img, size=SIZE):
    """En-boy oranını koruyarak kare tuvale yerleştirir. Dönen: tuval, (ölçek, x0, y0, w, h)."""
    h, w = img.shape[:2]
    s = size / max(h, w)
    nw, nh = max(1, round(w * s)), max(1, round(h * s))
    small = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_LINEAR)
    x0, y0 = (size - nw) // 2, (size - nh) // 2
    out = np.full((size, size, 3), 255, np.uint8)
    out[y0:y0 + nh, x0:x0 + nw] = small
    return out, (s, x0, y0, nw, nh)


def load_checkpoint(path):
    ck = torch.load(path, map_location="cpu", weights_only=True)
    m = build_model(ck["arch"])
    m.load_state_dict(ck["state"])
    return m.eval(), ck


@torch.no_grad()
def predict_mask(model, rgb, up=2, tta=True):
    """RGB görüntü -> sınıf maskesi (görüntünün küçültülmüş halinin `up` katı çözünürlükte).

    tta: görüntü 4 yönde okunup olasılıkların ortalaması alınır. Notebook'taki test
    sonuçları tta olmadan ölçülmüştür.
    """
    # Kenara dayanan çizimlerde dış duvar bozuluyor, çevresine beyaz boşluk eklenir
    pad = round(max(rgb.shape[:2]) * 0.05)
    rgb = cv2.copyMakeBorder(rgb, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=(255, 255, 255))
    canvas, (s, x0, y0, nw, nh) = letterbox(rgb)
    x = torch.from_numpy(((canvas / 255.0 - MEAN) / STD).astype(np.float32)).permute(2, 0, 1)[None]
    prob = 0
    for k in (range(4) if tta else (0,)):
        v = torch.rot90(x, k, (2, 3))
        if k % 2:
            v = v.flip(3)
        z = model(v).softmax(1)
        if k % 2:
            z = z.flip(3)
        prob = prob + torch.rot90(z, -k, (2, 3))
    m = round(pad * s)
    prob = prob[:, :, y0 + m:y0 + nh - m, x0 + m:x0 + nw - m]
    prob = nn.functional.interpolate(prob, scale_factor=up, mode="bilinear", align_corners=False)
    return prob.argmax(1)[0].byte().numpy()
