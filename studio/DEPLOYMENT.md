# Inhabiting Perception Studio
## Production release for local Windows use

### Install or update

1. Extract the ZIP outside the installation folder and close any running Studio server.
2. Run `Install Production Update.cmd` to update `D:\桌面\skills\workflow demo\Local Reference Studio`. The updater backs up the files it replaces and keeps the existing SQLite database and asset folders. You can also use the standalone `Studio` folder in the ZIP.
3. Double-click `Start Studio.cmd` in the chosen installation folder. Use Python 3.12 for the tested environment. The first launch installs the pinned Python image-processing packages locally if they are missing. It may require internet access for pip. Fabric.js and Three.js are bundled.
4. Open `http://127.0.0.1:8765/studio/`. If the port is occupied, close the earlier process or pass `--port 8766` to the launcher. Use the same port for browser draft recovery.
5. Under **My Projects**, open an existing study or a **Production holdout** validation project. Open **Original Paintings** to add an indexed painting as a background or cut a new fragment.

The package contains site previews, results and app files. It reads the source paintings and existing Phase 03 and Phase 04 files from the full dataset folder. It does not include full-resolution original paintings or a copy of the live project database. Change `Dataset Root.txt` or pass `--sources PATH` if the source folders are elsewhere. Use `--storage PATH` to place persistent files on a separate local disk.

### Data coverage

- **300 Impressionist paintings** have visual measurements and up to five weighted composition matches. Whole paintings can be added directly and saved as editable asset references.
- **300 abstract references** are available to matching and to the spatial engine. The original 25 reference measurements and frozen normalization remain the baseline. New geometric evidence is identified separately in the catalogue.
- The **159 existing semantic and abstract cutouts** retain their published matches and sound selections. Stored studies and custom assets keep their original IDs.
- The **84 screened natural recordings** are included in the playable archive. The release excludes audio that failed the previous voice and music screening. Whole-painting sound suggestions are based on screened tags. Precomputed ImageBind results belong to the previously measured fragments.
- A painting-level holdout used eight originals absent from the earlier development sets and recorded prior cases. The test scored them against the frozen set of 25 references before the reference pool was expanded. No holdout painting was used to refit normalization.

### Save, reopen and backup

Named projects, independent draft recovery and reusable assets are separate. Editable layers retain the source ID and version, transforms and crop, visibility and lock state, layer order, selected recommendations and relevant spatial settings. Use Save As to keep an independent copy. JSON import requires the referenced assets. Restoring a backup requires both the SQLite index and the referenced asset files.

Stop Studio before copying the entire `studio-data` directory for a portable backup. For online backups use the SQLite backup API and keep the corresponding immutable asset folders. To roll back the application, stop Studio and restore the files from the dated production backup folder. Newly imported validation projects depend on the production catalogue.

### Asset ownership and credits

Use **Dataset Credits** in the website footer or `dist/data/asset-attribution.json` for stable IDs, work or recording titles, credited creators, source and recorded licenses. These rights statements were carried forward from the dataset records. Crops and renders retain source attribution. Distribution decisions should account for the original source terms and the destination. The package includes the Fabric.js and Three.js software notices. The project code and locally authored collages have no new license grant in this release.

### Deployment boundary

This release targets a local single-user workstation. The server binds to loopback and uses local SQLite and file storage. A networked or public release needs a chosen hosting target, authenticated project ownership, backups, access controls, TLS and a review of publication rights. No public deployment was performed.

### Rebuild the catalogue

From the Studio folder, run `python build-catalogue.py --datasets PATH` in the provisioned Python environment. Use the existing Phase 03 normalizer and Phase 04 configuration. Serve only the generated index and the approved previews. The npm build dependencies are separate from the runtime archive. Use the existing `spatial-src/build-spatial.mjs` with a directory containing the pinned Three.js and esbuild dependencies to rebuild the spatial browser bundle.
