# Floor Plan to 3D

Upload a 2D floor plan image and walk through the house in 3D in the browser. A segmentation network finds walls, doors and windows; geometry code turns the predicted mask into a 3D scene.

**Deep Learning course project**
Ender Dağ (152120211047), Altun Hajimammadov (152120211136)

## Pipeline

```
image -> 512x512 -> U-Net -> 4-class mask -> cleaning + polygons -> JSON -> Three.js
```

Classes: background, wall, door, window.

## Models

| Name | Encoder | Pretrained | Parameters |
|---|---|---|---|
| `unet` | plain U-Net, written from scratch | no | 8.6 M |
| `resnet34` | ResNet34 | ImageNet | 24.4 M |

Both are trained with the same data, augmentation, loss (weighted cross-entropy + Dice), optimizer and number of epochs. The best epoch is chosen on the validation set; the test set is used once at the end.

## Repository

| Path | Content |
|---|---|
| `training/train_segmentation.ipynb` | Data preparation, training, evaluation (Google Colab, T4 GPU) |
| `app/model.py` | Network definitions and prediction |
| `app/vectorize.py` | Mask to wall, door, window and room polygons |
| `app/main.py` | FastAPI server |
| `app/static/index.html` | 3D viewer |

## Run the app

Python 3.10 or newer is required.

```
cd app
pip install -r requirements.txt
python main.py
```

On Windows, double-click `app/baslat.bat` instead. The browser opens at `http://localhost:8000`.

Trained weights (`best_*.pt`) are not stored in git. Put them in `app/weights/`. If there are several, the one with the best validation score is used. Without weights, only the built-in sample ("Örnek evi aç") works. That sample is a hand-made mask, not a model prediction.

## Train

Open the notebook in Google Colab, select a T4 GPU and run the cells in order. The dataset (5.5 GB) is downloaded from Zenodo. Checkpoints and figures are written to Google Drive.

## Limitations

- Ceiling (2.7 m), door (2.1 m) and window sill (0.9 m) heights are assumptions; they cannot be read from a 2D plan.
- If the user gives no measurement, the scale is estimated by assuming a 0.9 m door width.
- A room is a fully enclosed area. If the predicted walls have gaps, neighbouring rooms merge.

## Credits

- Dataset: A. Kalervo, J. Ylioinas, M. Häikiö, A. Karhu, J. Kannala, "CubiCasa5K: A Dataset and an Improved Multi-Task Model for Floorplan Image Analysis", SCIA 2019. Licensed CC BY-NC 4.0; not included here.
- [segmentation_models.pytorch](https://github.com/qubvel-org/segmentation_models.pytorch), [Three.js](https://threejs.org) (MIT)
