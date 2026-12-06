# Inhabiting Perception

Inhabiting Perception is a research prototype for translating layered pictorial collage into interactive spatial composition. It uses visual evidence from Impressionist paintings and abstract compositions alongside natural sound. Local Reference Studio is the current browser interface. Gesture Score is an earlier Streamlit experiment in collage and musical interaction.

## Run Local Reference Studio

Requirements are Windows with Python 3.12 and a modern WebGL browser. The bundled Fabric.js and Three.js are used at runtime. Node.js and npm are needed only to rebuild the browser bundle. The Python server runs on loopback.

1. Download the instructor-approved OneDrive dataset and extract it. Keep all subfolders and filenames from `Public_Candidate`. The OneDrive URL will be added here after the author approves publication.
2. In PowerShell, from the root of this repository, run:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe setup_datasets.py '..\OneDrive_Datasets\Public_Candidate'
.\.venv\Scripts\python.exe studio/start-studio.py
```

Open http://127.0.0.1:8765/studio/ if the browser does not open. Use `--port 8766` when port 8765 is in use. The dataset setup writes the absolute data root to the ignored `studio/Dataset Root.txt` and installs runtime JSON and previews under `studio/dist/`. Rerun setup after moving the datasets. You can also pass `--sources PATH` to `studio/start-studio.py`. Local projects and drafts are written under `studio/studio-data/`.

Open **Original Paintings** or **Fragments**, add and arrange layers, then select **Generate 3D space**. Use **Save Project** to keep an editable collage. Use **Dataset Credits** for source links, artwork attribution and recorded licensing. Some secondary studies and review assets require the separately reviewed overlay.

### Open the saved projects in My Projects

The public dataset starts with an empty project list. The reviewed dataset overlay contains the editable academic project snapshot and its backing assets. To install it separately while preserving your existing project store, run these commands from the repository root in PowerShell:

```powershell
.\.venv\Scripts\python.exe setup_datasets.py '..\OneDrive_Datasets\Public_Candidate' --review-overlay '..\OneDrive_Datasets\Hold_For_Review' --storage .\studio\studio-data\reviewed-history
.\.venv\Scripts\python.exe studio/start-studio.py --storage .\studio\studio-data\reviewed-history
```

Open **My Projects** on the running website. You can edit the recovered projects and use **Save Project** or **Save As**. Reuse the same `--storage` path at every launch to see later saves. Both local stores are ignored by Git. Obtain the review overlay separately from the author or instructor.

## Workflow and code

| Stage | Entrypoints and outputs |
| --- | --- |
| Collect and review source data | `notebooks/abstract_art_dataset.ipynb`, `impressionist_dataset.ipynb`, `nature_audio_dataset_100.ipynb`; painting and recording registries preserve source URLs and attribution. |
| Cut and describe visual elements | `notebooks/phase02_fragment_library*.ipynb`, `studio/phase03.py`; semantic and abstract crops, masks, context crops, raw features and normalized vectors. |
| Match forms and sounds | `studio/phase04.py`, `studio/category_audio.py`, `studio/build-catalogue.py`, `workflow/dataset-tools/`; composition matches, reference geometry and screen-reviewed sound suggestions, including precomputed ImageBind results. |
| Edit collages and translate geometry | `studio/dist/assets/` for collage, crop and project editing. `studio/spatial-src/engine/` and `studio/spatial-src/studio-spatial.mjs` for reference-driven 3D generation. |
| Render and spatialize | `studio/spatial-src/` for artistic rendering and navigable sound mixing. `workflow/history/` includes preparation, rendering and browser checks for the saved collections. |
| Earlier interface | `legacy-streamlit/` includes the Streamlit UI, YOLOE service, optional local scene service and gesture/music experiment. |

The workflow notebooks use `STUDIO_DATASETS` for copied project dataset paths. Set it to a writable local dataset working copy before launching Jupyter from the repository root. Install `requirements-workflow.txt` in a separate environment. Research notebooks may download models, call collection APIs, or regenerate files. Freesound credentials are optional and must come from environment variables. FFmpeg, Python audio codecs, suitable PyTorch wheels and upstream model checkpoints are needed for audio or model recomputation. The main website uses existing analysis records and needs none of those credentials or checkpoints.

```powershell
Set-Location studio/spatial-src
npm ci
npm run build
```

Historical experiments under `workflow/` document prior phases. Some use former workspace paths, phase-specific fixtures, archived packages or browser dependencies. Run collection and installer tools on a working copy after reviewing their output paths. The main website uses the current `studio/` entrypoint above.

## Dataset layout

| Path relative to dataset root | Contents |
| --- | --- |
| `impressionist paintings dataset/paintings/` | Original paintings and metadata. Studio resolves originals by `painting_NNN.jpg`. |
| `impressionist paintings dataset/fragment_library/` | `fragments.json`, per-painting records, cutouts, masks, by-category groups and contact sheets. Fragment IDs join to painting IDs and mask paths. |
| `abstract_dataset/` | Abstract originals, review metadata and `phase03_features/`. Keep normalized vectors and normalization files together. |
| `inhabiting-perception-phase-04/` | Scoring weights, reference and fragment catalogues, recommendations and evidence atlas. |
| `Landscape_Audio_Dataset/` | Recording and segment metadata. Raw audio and review versions are in the local review overlay. The primary Studio uses the screened OGG previews. |
| `studio-runtime/data/` and `studio-runtime/media/` | Rendered site data, credits, thumbnails, preview audio, cards and starter collage. Atlas records join original painting, abstract reference and recording IDs. |
| `Hold_For_Review/studio-storage/` | Filtered SQLite snapshot and backing files. Keep the snapshot with `assets/`. |
| `Hold_For_Review/Studio Collection - 30 Collages/` and `Studio Validation - 20 Layered Collages/` | Composite images, renders, scenes, inputs and verification evidence. |

## Legacy Gesture Score

Install the legacy requirements in a separate Python 3.12 environment. Merge the reviewed `legacy-streamlit-static/` overlay into `legacy-streamlit/static/`. Run from `legacy-streamlit/` with `python -m streamlit run app.py --server.port 8502`. Run `python yoloe_service.py` in another terminal for semantic search, following that service’s model setup. This service uses port 8765, so run the current Studio on another port if running both at once. Scene AI is optional and has separate setup and dependencies. See the original legacy README for the historical feature map.

## Credits and release

Third-party media keeps recorded provider, creator, source and license fields. The full attribution data lives in the dataset bundle. Software notices distributed with the primary browser build are in `studio/dist/assets/vendor/`. The author should confirm the license for original project code before granting reuse rights. Data license and publication notes are in `OneDrive_Datasets/README.md` in the submission bundle.


Historical browser code references extracted media under `/media/`. To reproduce a prior fixture, install the applicable reviewed runtime media and its phase-specific inputs. The current Studio setup works independently of these historical fixtures.
