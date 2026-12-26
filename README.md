# MoveSee Rar

**English** · [简体中文](README.zh-CN.md)

A WinRAR-style archiver for Windows: the same toolbar, address bar, six-column file list, context menus, "Archive name and parameters" / "Extraction path and options" dialogs, and the familiar progress bar.

The UI is built with Electron (HTML/CSS/JS). All compression work is delegated to **bundled command-line engines** — 7-Zip and the WinRAR console engine — shipped inside `engine/`, so the target machine needs no Node.js, no 7-Zip, no WinRAR and no network access.

![Main window](screenshots/10-main-zh.png)

> Released for **personal use only**. See [LICENSE](LICENSE). Not for commercial redistribution — the bundled `Rar.exe` belongs to WinRAR, which is shareware.

---

## Features

| Area | What you get |
| --- | --- |
| Create archives | **7z, zip, tar, rar**; compression level store→ultra; volumes (1 MB–4480 MB); passwords (7z AES-256, zip optional AES-256, rar via WinRAR); delete source files after archiving |
| Browse archives | 7z, zip, rar, tar, gz, tgz, xz, bz2, cab, iso …; double-click a folder to enter it; **double-click a file to open it with the system-associated application**; the address bar shows `archive\inner\path` |
| Open a file inside | Double-click / Enter / "View" extracts to a cache folder (`%TEMP%\MoveSee Rar-preview\<fingerprint>`) and hands it to the associated app; re-opening is instant. Also built-in text preview and "Save as…" |
| Extract | Whole archive or selection; target path, subfolder, overwrite/skip/auto-rename, password; open the destination when done |
| Other commands | Test integrity, view, delete entries (including rar), find across the archive, archive info, generate report, copy full path |
| Interaction | Drag & drop: **drop an archive while none is open and it simply opens it**; while an archive is open, dropped files go into the **currently displayed folder** and you stay there. Context menu, arrow keys / Ctrl+A / Shift multi-select, Delete, F5 refresh, F3 find, Backspace up |
| Languages | Simplified Chinese and English, switchable at runtime (Options → Language, or Settings), plus "follow system"; the choice is persisted |
| Explorer integration | **Installer build only**: multi-select files/folders → "Add to MoveSee Rar"; archive right-click → "Extract here" / "Extract to <name>\" (7z, zip, rar, tar, gz, tgz, bz2, xz, cab, iso) |

Adding files defaults to *add and replace*: new files are added, changed files with the same name are overwritten, and **every other entry stays untouched**. "Add and update" and "Synchronize archive contents" are also available.

## Screenshots

| Add dialog | Extract dialog |
| --- | --- |
| ![Add](screenshots/11-add-dialog.png) | ![Extract](screenshots/12-extract-dialog.png) |

| English UI | Settings (language) |
| --- | --- |
| ![English UI](screenshots/13-main-en.png) | ![Settings](screenshots/14-settings-en.png) |

## Download

The [Releases](https://github.com/zudar/Movesee-Rar/releases) page carries the source archive. Prebuilt binaries are **not** committed to the repository — build them locally with the scripts in [Build from source](#build-from-source) (they are not attached as release assets because each one is larger than GitHub's 64 MiB browser-upload limit).

| Build | File produced by the scripts | Size | Notes |
| --- | --- | --- | --- |
| Installer | `MoveSee-Rar-Setup-1.0.0.exe` | ~82 MB | Per-user install (no admin), desktop + Start menu shortcuts, uninstaller, Explorer context menu |
| Portable | `MoveSee-Rar-Portable-1.0.0.exe` | ~75 MB | Single exe, no registry writes; self-extracts to `%TEMP%\MoveSee-Rar` on first run (3–8 s) |
| Portable (green) | `MoveSee-Rar-Portable-Green-1.0.0.zip` | ~111 MB | Unzip anywhere and run `MoveSee Rar.exe`; delete the folder to uninstall |
| Source | `MoveSee-Rar-Source.zip` | ~2.4 MB | Source without `node_modules` / `dist` |

All runnable builds bundle the Electron runtime plus `7z.exe`, `7z.dll` and `Rar.exe`.

## Command line

The GUI and the CLI are the same executable (`MoveSee Rar.exe`):

```bat
MoveSee Rar                                 open the GUI
MoveSee Rar D:\backup.7z                    open this archive in the GUI
MoveSee Rar h                               help (also -h / -? / --help)

MoveSee Rar a  backup.7z  D:\project  -mx=9        create / append (format follows the extension)
MoveSee Rar a  secret.zip report.docx -p123456     create an encrypted archive
MoveSee Rar x  backup.7z  D:\restore  -o-          extract with paths; -o- skips existing files
MoveSee Rar e  backup.7z  D:\flat                  extract without paths
MoveSee Rar l  backup.7z                           list
MoveSee Rar t  backup.7z                           test integrity
MoveSee Rar d  backup.7z  project\old.log          delete an entry
```

Options: `-p<password>` (no space), `-mx=0..9` (0 store … 9 ultra), `-o+` / `-o-`.
Exit codes: `0` success, `1` failure, `2` bad arguments — usable from scripts.

Three extra entry points used by the Explorer context menu (they also work from scripts):

```bat
MoveSee Rar --shell-add "D:\a.txt" "D:\b"        new-archive dialog (multiple paths merged into one archive)
MoveSee Rar --shell-extract-here "D:\backup.7z"  extract next to the archive, then exit
MoveSee Rar --shell-extract-to   "D:\backup.7z"  extract into D:\backup\, then exit
```

> Use the installer or the green build for CLI work. The single-file portable build is an NSIS self-extractor whose child process has no stdout handle, so console output is lost (the GUI works fine).

Notes:

- Quote paths that contain spaces; entry paths may use `/` or `\`.
- The binary is a Windows GUI-subsystem app, so PowerShell's `>` redirection yields an empty file. Use `| Out-File` or `cmd /c "... > log.txt"`.

## Explorer integration (installer only)

Written to `HKCU\Software\Classes` at install time by `build/installer.nsh` (no admin rights needed) and removed on uninstall:

| Menu item | Multi-select | Behaviour |
| --- | --- | --- |
| Files / folders → "Add to MoveSee Rar" | yes (`MultiSelectModel=Player`) | All selected items are merged into a single "Archive name and parameters" dialog; the default name follows the first item and the target is that item's folder |
| Archive → "Extract here" | single | Extract into the archive's own folder |
| Archive → "Extract to <name>\" | single | Extract into `<folder>\<archive name>\` |

Multiple `--shell-add` invocations (Explorer starts one per selected item) are merged: the app is single-instance, and the first instance debounces for 700 ms to collect every path before showing one dialog.

## Languages

`Options → Language` (Simplified Chinese / English / Follow system) or the "Interface language" dropdown in Settings. The choice is stored in `%APPDATA%\MoveSee Rar\settings.json`:

```json
{ "lang": "auto" }
```

`auto` follows the system locale. The menu bar, window title, dialog titles, messages, status bar, help and about text all switch immediately, without a restart. Internally the Chinese strings are the dictionary keys (`renderer/locales.js`), and `renderer/i18n.js` rewrites text nodes with a TreeWalker while remembering the originals, plus a MutationObserver for late-inserted rows and dialogs — so switching back to Chinese is lossless.

## Engines and licensing

| Format | Engine | Notes |
| --- | --- | --- |
| 7z / zip / tar (read + write) | `engine/7z.exe` + `engine/7z.dll` | Bundled, 7-Zip 25.01, LGPL (`engine/7-Zip-License.txt`) |
| rar and other formats (read) | `engine/7z.exe` | The bundled engine reads RAR/RAR5, ISO, CAB … |
| rar (write) | `engine/Rar.exe` | Bundled, WinRAR 6.24 console version (`engine/WinRAR-License.txt`) |

Lookup order: environment variables (`SEVENZIP` / `RAREXE`) → `engine\` next to the program → system install paths (`C:\Program Files\7-Zip`, `C:\Program Files\WinRAR`).

7-Zip is LGPL and may be redistributed. `Rar.exe` is part of WinRAR, which is **shareware** — that is why this project is published for personal use only. For commercial redistribution, obtain a WinRAR license (`rarreg.key`) or let users install WinRAR themselves (rar *writing* is disabled automatically when `Rar.exe` is missing).

## Build from source

Requires Node.js 18+ and npm:

```bat
npm install
npm start                 :: run in development mode
```

Packaging:

```bat
powershell -ExecutionPolicy Bypass -File tools\make-icon.ps1        :: generate build\app.ico
powershell -ExecutionPolicy Bypass -File tools\build-installer.ps1  :: dist\MoveSee-Rar-Setup-<version>.exe
npx electron-builder --prepackaged dist\win-unpacked --win portable --x64
```

`build-installer.ps1` performs three steps: `electron-builder --dir` → stamp icon and version info into `dist\win-unpacked\MoveSee Rar.exe` with `rcedit` → `electron-builder --prepackaged … --win nsis`.

Behind a slow network, set the mirrors first:

```bat
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
set CSC_IDENTITY_AUTO_DISCOVERY=false
```

## Project layout

```
main.js                 main process: window, native menu, IPC, CLI, shell verbs, i18n settings
preload.js              contextBridge API exposed to the renderer
archive.js              engine wrapper: 7z / Rar invocation, progress parsing, destination dir
engine/                 bundled 7z.exe, 7z.dll, Rar.exe and their licenses
renderer/               index.html, style.css, app.js, locales.js, i18n.js, app.png
build/                  app.ico, installer.nsh (Explorer integration)
tools/                  make-icon.ps1, build-installer.ps1, rcedit-x64.exe
test/smoke.js           engine smoke tests (node test/smoke.js)
screenshots/            UI screenshots used by the README
```

## Implementation notes

- **Listing**: a single `7z l -slt -ba` call returns every entry; the renderer builds an index by path, and folder navigation is pure front-end work.
- **Filenames**: 7-Zip is called with `-sccUTF-8` and Rar with `-scuc` to avoid GBK mojibake.
- **Adding into the current folder**: 7-Zip has no "prefix" switch, so files are staged in a temp tree (`staging/<current path>/<name>`, hard links where possible) and that temp root becomes `cwd`; the staging directory is removed afterwards. Behaviour is identical for 7z, zip, tar and rar.
- **Drag & drop**: `File.path` was removed in Electron 32, so the preload exposes `webUtils.getPathForFile` (`window.dbz.pathOf`).
- **Opening files with the associated app**: files are extracted to `%TEMP%\MoveSee Rar-preview\<md5(archive + size + mtime)>` and reused on later opens (this also avoids deleting a file the viewer still has open); read-only attributes are cleared so editors can save.
- **Never pass `-u` combos** such as `-up0q3r2x1y2z1` to 7-Zip: `-u` deletes entries not covered by the wildcard, which once wiped a whole archive when adding a single file.
- **Progress**: 7z is polled with `-bsp1` for real percentages; the Rar console only reports per-file progress, so the bar switches to indeterminate and shows the current file name.
- **Passwords**: passed as `-p<pwd>` to both engines. RAR's `-p-` means "empty password", not "do not ask", so archives are created **without** `-p`; `-p-` is only used when reading.
- **RAR path masks**: `Rar.exe` accepts backslashes only, so `a/b.txt` must be converted to `a\b.txt` or it reports "No files to extract".

## Known limitations

- The bundled `Rar.exe` is an unregistered WinRAR 6.24 console build; follow the license notes above.
- Passwords are passed on the command line, so other processes on the same machine could read them. Do not use this tool where that matters.
- Rar's console version gives no overall percentage, so rar operations show an indeterminate progress bar.
- Huge archives (tens of thousands of entries) are rendered in one go; up to ~50k entries stays smooth.
- Files opened with the associated application are **temporary copies** — edits are not written back into the archive. Use "Save as…" and add the file again.

## License

[Personal Use Only](LICENSE) — free to use, modify and build for yourself; no commercial redistribution. Bundled third-party components keep their own licenses (7-Zip LGPL, WinRAR shareware).
