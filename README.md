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

## Results

IoU on the 400 test plans of CubiCasa5k:

| Model | Wall | Door | Window | mIoU (4 classes) | mIoU (no background) |
|---|---|---|---|---|---|
| `unet` | 0.708 | 0.608 | 0.711 | 0.751 | 0.676 |
| `resnet34` | 0.728 | 0.627 | 0.729 | 0.766 | 0.695 |

![Training curves](results/training_curves.png)

Each model was trained once (15 epochs, seed 42), so small differences should not be over-interpreted. The app also averages predictions over four image orientations; the table does not include this step.

## Repository

| Path | Content |
|---|---|
| `training/train_segmentation.ipynb` | Data preparation, training, evaluation; executed for `unet` and the final comparison |
| `training/train_segmentation_resnet34.ipynb` | Same notebook, executed for `resnet34` |
| `results/` | Test metrics and training history (JSON), training curves |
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

Trained weights (`best_*.pt`) are not stored in git. Download `best_resnet34.pt` from the [Releases](https://github.com/enderdag00/floorplan-to-3d/releases) page and put it in `app/weights/`. If there are several, the one with the best validation score is used. Without weights, only the built-in sample ("Örnek evi aç") works. That sample is a hand-made mask, not a model prediction.

### Using the viewer

- **Maket / Üstten / İçinde gez** switch between the model view, the top view and walking (keys 1, 2, 3).
- While walking, use W A S D and drag to look around. Click the floor or the 2D plan to walk there; the plan shows your live position and view direction.
- **Evi dolaş** (key T) gives an automatic tour of the detected rooms that can be reached.
- **Ölçü gir** sets the scale from one known length. Room names can be edited in the list.
- The toolbar has sunlight, the plan projected on the floor, PNG export and GLB export.

## Train

Open the notebook in Google Colab, select a T4 GPU and run the cells in order. `MODELLER` in the settings cell selects which models to train. The dataset (5.5 GB) is downloaded from Zenodo. Checkpoints and figures are written to Google Drive.

## Limitations

- Ceiling (2.7 m), door (2.1 m) and window sill (0.9 m) heights are assumptions; they cannot be read from a 2D plan.
- If the user gives no measurement, the scale is estimated by assuming a 0.9 m door width.
- A room is a fully enclosed area. If the predicted walls have gaps, neighbouring rooms merge.

## Credits

- Dataset: A. Kalervo, J. Ylioinas, M. Häikiö, A. Karhu, J. Kannala, "CubiCasa5K: A Dataset and an Improved Multi-Task Model for Floorplan Image Analysis", SCIA 2019. Licensed CC BY-NC 4.0; not included here.
- [segmentation_models.pytorch](https://github.com/qubvel-org/segmentation_models.pytorch), [Three.js](https://threejs.org) (MIT), [Barlow](https://github.com/jpt/barlow) typeface (OFL)
