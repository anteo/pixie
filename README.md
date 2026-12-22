# <img src="docs/images/readme-icon.svg" alt="" width="48" height="48" align="absmiddle"> Pixie — ZX Spectrum graphics editor

[![English](https://img.shields.io/badge/lang-en-blue.svg)](README.md)
[![Русский](https://img.shields.io/badge/lang-ru-green.svg)](README.ru.md)

**[Open Pixie in your browser](https://anteo.github.io/pixie/)** · No installation or build step. You can also download the repository and open `index.html` locally.

Pixie lets you draw at individual pixel resolution while seeing how the result will look on a real ZX Spectrum screen. It supports the standard 256×192 bitmap and its 8×8 color attributes, with a switchable ZX attribute preview. Smaller canvases are available for artwork that does not need to fill the screen.

## Screenshots

Click a preview to open it at full size.

<table>
  <tr><th>ZX screen artwork</th><th>Pixel fonts</th><th>Drawing shapes</th><th>Reference tracing</th></tr>
  <tr>
    <td><a href="docs/images/artwork.en.png"><img src="docs/images/artwork.en.png" alt="Finished Pixie artwork and brush sizes" width="200"></a></td>
    <td><a href="docs/images/fonts.en.png"><img src="docs/images/fonts.en.png" alt="ZX ROM and system font text in Pixie" width="200"></a></td>
    <td><a href="docs/images/primitives.en.png"><img src="docs/images/primitives.en.png" alt="Ellipse, rectangle, filled rectangle, and polyline drawn in Pixie" width="200"></a></td>
    <td><a href="docs/images/tracing.en.png"><img src="docs/images/tracing.en.png" alt="Reference tracing preview and controls" width="200"></a></td>
  </tr>
</table>

## What you can do

- **Pixel brush.** Choose a square, round, or spray tip and set its size from 1 to 64 pixels. Draw or erase depending on the first pixel touched; a drag continues that action.
- **Text.** Rasterize the ZX ROM font or browser fonts into pixels. Drag the line beneath the text to position it while typing; Enter applies the text to the active layer.
- **ZX attribute preview.** See the combined layers with ZX color limits. Attributes within each layer remain tied to 8×8 cells; the switch affects the composite preview and PNG export.
- **Layers.** Move, reorder, merge, and manage visibility independently. Artwork can extend beyond the document while editing.
- **Reference images.** Place images beneath the artwork, then move, resize, reorder, or adjust their opacity without including them in exports.
- **Reference tracing.** Convert the chosen reference, or a selected part of it, into a floating pixel preview on the active layer.
- **Trace controls.** Adjust color, noise, dithering, and neighboring cell color consistency with a live preview.
- **Selections.** Copy, cut, erase, and move pixels in a floating selection before applying or canceling the change.
- **Selection resizing.** Scale a selection from its original pixels, so repeated resizing does not compound detail loss.
- **Transparency.** INK pixels are opaque. PAPER can be transparent for an entire 8×8 cell. The crossed-out palette swatch leaves the corresponding field unchanged. Erasing attributes clears PAPER or BRIGHT and preserves the bitmap and INK color.
- **Attribute painting.** Use drawing tools on whole 8×8 color cells instead of individual pixels.
- **Solo preview.** Highlight one or more layers while dimming the rest, including the combined ZX rendering when attribute preview is on.
- **Polylines.** Draw connected segments, with optional horizontal, vertical, or 45° constraint.
- **Rectangles.** Draw outlines or filled rectangles.
- **Ellipses.** Draw ellipse outlines or constrain them to circles.
- **Flood fill.** Fill a connected region of the active layer.
- **Right-button eraser.** Force erasing with the brush, rectangles, ellipse, or fill tool.
- **Navigation.** Zoom and pan the canvas; a compact navigator shows the visible area when scrolling is needed.

## Files

| Format | Use |
| --- | --- |
| `.pixie` | Save and reopen the editable project: canvas size, layers, transparency, solo state, embedded reference images, trace settings, and preview setting. The file contents are TOML. |
| `.scr` | Import or export a standard 6,912-byte ZX Spectrum screen. Export requires a full 256×192 canvas. |
| `.png` | Export the visible image, including transparency. The ZX preview switch determines whether colors are encoded to 8×8 attributes first. |

In browsers with the File System Access API, the first project save opens a file picker; later saves write to that same `.pixie` file. Opening a project through the editor also keeps its file handle for saving. Other browsers use a download instead and cannot overwrite an existing local file directly.

Refreshing the page or reopening Pixie in a new tab restores the latest workspace from browser storage, including unsaved artwork, references, undo history, tools, text in progress, and the canvas position. Saving a `.pixie` file is still the way to keep a portable copy.

The ZX Spectrum can store only one INK/PAPER color pair and one BRIGHT setting per 8×8 cell. Colors from overlapping or shifted layers may therefore be approximated when ZX preview is enabled or when exporting SCR. Merging layers also encodes the result to ZX attributes.

Painting sets each selected attribute in the 8×8 cell independently. An explicitly set BRIGHT applies to the hue underneath transparent PAPER, even after erasing the last INK pixel. Clear BRIGHT in attribute mode to return to the underlying brightness.

## Quick start

1. Open Pixie in your browser or open `index.html` from a local copy.
2. Create a document or import an SCR screen.
3. Save your work as `.pixie`; export `.scr` or `.png` when you need a finished image.

## Step-by-step examples

### Edit the colors of an SCR screen

1. Import a `.scr` screen with `Cmd/Ctrl+Shift+O`.
2. Press `A` for attribute mode. Choose INK, PAPER, or BRIGHT in the palette and paint over an 8×8 cell. A crossed-out swatch keeps that attribute as it is.
3. Save a `.pixie` project to keep editing later, or export a new `.scr` with `Cmd/Ctrl+Shift+S`.

### Trace an image in ZX colors

1. Add an image to References and position it on the canvas. Select the reference, then press `K` to start tracing.
2. Adjust contrast, saturation, and dithering in the live preview. Press `Enter` to apply the trace to the active layer.
3. Refine the result with the brush and export it as PNG or, on a full 256×192 canvas, as SCR.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `B`, `D`, `R`, `F`, `E`, `P`, `S`, `M`, `T` | Brush, polyline, rectangle, filled rectangle, ellipse, fill, selection, move layer, text |
| `A`, `Z`, `G` | Attribute painting, ZX preview, grid |
| `H` | Cycle the BRIGHT palette through 1 (sun), 0 (moon), and keep current value (crossed-out square) |
| `K`, `Enter`, `Escape` | Start tracing the selected reference; apply or cancel the preview |
| `Arrow keys`, `Shift+arrow keys` | Move a selection by 1 pixel or to the next 8×8 cell boundary; move the layer when the Move Layer tool is active; otherwise scroll the canvas (Shift scrolls faster) |
| `Shift+drag` with Move Layer | Snap the layer offset to 8×8 cell boundaries |
| `Enter` | Apply a floating selection and dismiss its outline |
| `Cmd/Ctrl+A` | Select the entire canvas |
| `Delete`, `Backspace` | Clear the selection. In attribute mode, clear PAPER and BRIGHT if enabled in the palette. Copy captures the enabled fields, cut also clears PAPER and BRIGHT, and paste applies the copied fields. |
| `Alt+1`…`Alt+9`, `Alt+0` | Set zoom; fit the canvas |
| `Alt+Shift+1`…`Alt+Shift+8` | Set a 1–8 pixel brush size; larger sizes use the slider |
| `L`, `Shift+L`, `Shift+M` | Add layer, delete layer, merge with layer below |
| `V`, `Shift+V` | Toggle the active layer's visibility or solo preview |
| `Cmd/Ctrl+O`, `Cmd/Ctrl+S` | Open or save a Pixie project |
| `Cmd/Ctrl+Shift+O`, `Cmd/Ctrl+Shift+S` | Import or export SCR |

The interface follows the browser's language: Russian when its first preferred language is Russian, English otherwise.

## Releases

The version appears in the top-right corner of the editor. The site itself needs no build step. To make a release, run `npm ci` once, then `npm run release-it`. The release command updates the version in `package.json`, the lockfile, and `index.html`, then creates a version commit and Git tag and pushes them. It does not publish to npm.
