window.PIXIE_LAYER = (() => {
  const MAX_W = 256, MAX_H = 192;
  const INK = 0x07, PAPER = 0x38, BRIGHT = 0x40;
  const ATTR_FIELDS = INK | PAPER | BRIGHT;
  const ERASABLE_ATTR_FIELDS = PAPER | BRIGHT;
  const offset = (x, y) => ((y & 0xc0) << 5) | ((y & 7) << 8) | ((y & 0x38) << 2) | (x >> 3);
  const attrIndex = (x, y) => (y >> 3) * 32 + (x >> 3);
  // INK bits are always opaque; PAPER transparency belongs to the whole 8×8 cell.
  function emptyLayer(name) {
    return { name, visible: true, solo: false, x: 0, y: 0,
      bitmap: new Uint8Array(6144), attrs: new Uint8Array(768).fill(0x47),
      paperMask: new Uint8Array(768), attrMask: new Uint8Array(768), extra: new Map() };
  }
  const basePixel = (x, y) => x >= 0 && x < MAX_W && y >= 0 && y < MAX_H;
  const extraKey = (x, y) => `${Math.floor(x / 8)},${Math.floor(y / 8)}`;
  function extraCell(layer, x, y, create = false) {
    const key = extraKey(x, y);
    let cell = layer.extra?.get(key);
    if (!cell && create) {
      cell = { bitmap: new Uint8Array(8), paperOpaque: false, attrMask: 0, attr: 0x47 };
      if (!layer.extra) layer.extra = new Map();
      layer.extra.set(key, cell);
    }
    return cell;
  }
  function layerBit(layer, x, y) {
    const bitMask = 128 >> (x & 7);
    if (basePixel(x, y)) return !!(layer.bitmap[offset(x, y)] & bitMask);
    const cell = extraCell(layer, x, y);
    return !!(cell && cell.bitmap[y & 7] & bitMask);
  }
  function layerOpaque(layer, x, y) {
    if (layerBit(layer, x, y)) return true;
    if (basePixel(x, y)) return !!layer.paperMask[attrIndex(x, y)];
    const cell = extraCell(layer, x, y);
    return !!cell?.paperOpaque;
  }
  function layerPaperOpaque(layer, x, y) {
    if (basePixel(x, y)) return !!layer.paperMask[attrIndex(x, y)];
    return !!extraCell(layer, x, y)?.paperOpaque;
  }
  function layerAttr(layer, x, y, fallback = 0x47) {
    if (basePixel(x, y)) return layer.attrs[attrIndex(x, y)];
    return extraCell(layer, x, y)?.attr ?? fallback;
  }
  function layerAttrMask(layer, x, y) {
    if (basePixel(x, y)) return layer.attrMask[attrIndex(x, y)];
    return extraCell(layer, x, y)?.attrMask ?? 0;
  }
  function clearLayerAttr(layer, x, y, mask = 0xff) {
    if (basePixel(x, y)) layer.attrMask[attrIndex(x, y)] &= ~mask;
    else {
      const cell = extraCell(layer, x, y);
      if (cell) cell.attrMask &= ~mask;
    }
  }
  function writeLayerBit(layer, x, y, on) {
    const bitMask = 128 >> (x & 7);
    if (basePixel(x, y)) {
      const index = offset(x, y);
      layer.bitmap[index] = on ? layer.bitmap[index] | bitMask : layer.bitmap[index] & ~bitMask;
      return;
    }
    const cell = extraCell(layer, x, y, on);
    if (!cell) return;
    const row = y & 7;
    cell.bitmap[row] = on ? cell.bitmap[row] | bitMask : cell.bitmap[row] & ~bitMask;
  }
  function writeLayerPaper(layer, x, y, opaque) {
    if (basePixel(x, y)) layer.paperMask[attrIndex(x, y)] = opaque ? 1 : 0;
    else {
      const cell = extraCell(layer, x, y, opaque);
      if (cell) cell.paperOpaque = opaque;
    }
  }
  function writeLayerAttr(layer, x, y, value, mask = 0xff) {
    if (!mask) return;
    if (basePixel(x, y)) {
      const index = attrIndex(x, y);
      layer.attrs[index] = (layer.attrs[index] & ~mask) | (value & mask);
      layer.attrMask[index] |= mask & ATTR_FIELDS;
    } else {
      const cell = extraCell(layer, x, y, true);
      cell.attr = (cell.attr & ~mask) | (value & mask);
      cell.attrMask |= mask & ATTR_FIELDS;
    }
  }
  function cellAttributeFields(layer, x, y) {
    const mask = layerAttrMask(layer, x, y);
    return layerPaperOpaque(layer, x, y) ? mask | PAPER : mask & ~PAPER;
  }
  function eraseCellAttributes(layer, x, y, fields) {
    fields &= ERASABLE_ATTR_FIELDS;
    if (!fields) return;
    clearLayerAttr(layer, x, y, fields);
    if (fields & PAPER) writeLayerPaper(layer, x, y, false);
  }
  const restoreAttrFields = mask => mask === 1 ? ATTR_FIELDS : mask;
  function restoreAttrMask(layer) {
    if (layer.attrMask) {
      if (layer.attrMask.includes(1)) layer.attrMask = layer.attrMask.map(restoreAttrFields);
    } else {
      layer.attrMask = layer.paperMask.map(restoreAttrFields);
      for (let y = 0; y < MAX_H; y++) for (let x = 0; x < MAX_W; x += 8) {
        if (layer.bitmap[offset(x, y)]) layer.attrMask[attrIndex(x, y)] = ATTR_FIELDS;
      }
    }
    for (const cell of layer.extra?.values() || []) {
      if (cell.attrMask !== undefined) continue;
      const present = cell.attrPresent ?? (cell.paperOpaque || cell.bitmap.some(Boolean));
      cell.attrMask = present ? ATTR_FIELDS : 0;
    }
    return layer;
  }
  function cloneExtra(extra) {
    return new Map([...(extra || [])].map(([key, cell]) => [key,
      { bitmap: cell.bitmap.slice(), paperOpaque: cell.paperOpaque,
        attrMask: cell.attrMask, attr: cell.attr }]));
  }
  function cloneLayer(layer) {
    return { ...layer, bitmap: layer.bitmap.slice(), attrs: layer.attrs.slice(),
      paperMask: layer.paperMask.slice(), attrMask: layer.attrMask.slice(), extra: cloneExtra(layer.extra) };
  }
  function cellsWithInkColor(layer, color, selection) {
    const cells = [];
    function consider(x, y) {
      if (selection) {
        const left = layer.x + x, top = layer.y + y;
        if (left + 8 <= selection.x || left >= selection.x + selection.w ||
            top + 8 <= selection.y || top >= selection.y + selection.h) return;
      }
      const attr = layerAttr(layer, x, y);
      if ((attr & INK) !== color) return;
      const paperOpaque = layerPaperOpaque(layer, x, y);
      if (paperOpaque && ((attr & PAPER) >> 3) === color) return;
      let inkPixels = 0;
      for (let dy = 0; dy < 8; dy++) for (let dx = 0; dx < 8; dx++) {
        if (layerBit(layer, x + dx, y + dy)) inkPixels++;
      }
      // A flipped bitmap can preserve opacity only when all 64 pixels are covered.
      if (inkPixels && (paperOpaque || inkPixels === 64)) cells.push({ x, y });
    }
    for (let y = 0; y < MAX_H; y += 8) for (let x = 0; x < MAX_W; x += 8) consider(x, y);
    for (const key of layer.extra.keys()) {
      const [x, y] = key.split(',').map(Number);
      consider(x * 8, y * 8);
    }
    return cells;
  }
  function swapCellColorRoles(layer, { x, y }) {
    const attr = layerAttr(layer, x, y);
    const colors = ((attr & INK) << 3) | ((attr & PAPER) >> 3);
    const hadPaper = layerPaperOpaque(layer, x, y);
    writeLayerAttr(layer, x, y, colors, INK | PAPER);
    if (!hadPaper) clearLayerAttr(layer, x, y, INK);
    writeLayerPaper(layer, x, y, true);
    for (let dy = 0; dy < 8; dy++) for (let dx = 0; dx < 8; dx++)
      writeLayerBit(layer, x + dx, y + dy, !layerBit(layer, x + dx, y + dy));
  }
  return { INK, PAPER, BRIGHT, ATTR_FIELDS, ERASABLE_ATTR_FIELDS, offset, attrIndex, emptyLayer, extraKey,
    layerBit, layerOpaque, layerPaperOpaque, layerAttr, layerAttrMask,
    writeLayerBit, writeLayerPaper, writeLayerAttr, clearLayerAttr, cellAttributeFields, eraseCellAttributes,
    restoreAttrFields, restoreAttrMask, cloneLayer, cellsWithInkColor, swapCellColorRoles };
})();

window.PIXIE_GEOMETRY = (() => {
  const rectangle = (a, b) => ({
    x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1,
  });
  const cellPoint = (point, origin = { x: 0, y: 0 }) =>
    ({ x: (point.x - origin.x) >> 3, y: (point.y - origin.y) >> 3 });
  function alignCellSelection(bounds, origin) {
    const x = origin.x + ((bounds.x - origin.x) & ~7);
    const y = origin.y + ((bounds.y - origin.y) & ~7);
    const right = origin.x + ((bounds.x + bounds.w - 1 - origin.x) & ~7) + 8;
    const bottom = origin.y + ((bounds.y + bounds.h - 1 - origin.y) & ~7) + 8;
    return { x, y, w: right - x, h: bottom - y };
  }

  function selectionRectangle(a, b, snap, width, height) {
    const rect = rectangle(a, b);
    if (!snap) return rect;
    const x = Math.floor(rect.x / 8) * 8, y = Math.floor(rect.y / 8) * 8;
    return { x, y, w: Math.min(width, Math.ceil((rect.x + rect.w) / 8) * 8) - x,
      h: Math.min(height, Math.ceil((rect.y + rect.h) / 8) * 8) - y };
  }
  const contains = (selection, point) => !!selection && !!point &&
    point.x >= selection.x && point.x < selection.x + selection.w &&
    point.y >= selection.y && point.y < selection.y + selection.h;
  const sameSelection = (a, b) => a === b || !!a && !!b &&
    a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

  function scaleSelection(data, width, height) {
    const step = data.attrFields ? 8 : 1;
    const columns = width / step, rows = height / step, sourceColumns = data.w / step;
    const colors = new Uint8Array(columns * rows);
    const bits = data.bits ? new Uint8Array(colors.length) : undefined;
    const opacity = data.opacity ? new Uint8Array(colors.length) : undefined;
    const attrPresence = data.attrPresence ? new Uint8Array(colors.length) : undefined;
    for (let y = 0; y < rows; y++) {
      const sourceY = Math.floor(y * data.h / height);
      for (let x = 0; x < columns; x++) {
        const sourceX = Math.floor(x * data.w / width);
        const source = sourceY * sourceColumns + sourceX, target = y * columns + x;
        colors[target] = data.colors[source];
        if (bits) bits[target] = data.bits[source];
        if (opacity) opacity[target] = data.opacity[source];
        if (attrPresence) attrPresence[target] = data.attrPresence[source];
      }
    }
    return { ...data, w: width, h: height, bits, colors, opacity, attrPresence };
  }

  function resizedSelection(bounds, handle, dx, dy, snap, width, height) {
    const extent = (size, maximum) => {
      if (!snap || maximum < 8) return Math.max(1, Math.min(maximum, size));
      return Math.max(8, Math.min(Math.floor(maximum / 8) * 8, Math.round(size / 8) * 8));
    };
    let { x, y, w, h } = bounds;
    if (dx && handle.includes('w')) {
      w = extent(bounds.w - dx, Math.min(width, bounds.x + bounds.w));
      x = bounds.x + bounds.w - w;
    } else if (dx && handle.includes('e')) w = extent(bounds.w + dx, Math.min(width, width - bounds.x));
    if (dy && handle.includes('n')) {
      h = extent(bounds.h - dy, Math.min(height, bounds.y + bounds.h));
      y = bounds.y + bounds.h - h;
    } else if (dy && handle.includes('s')) h = extent(bounds.h + dy, Math.min(height, height - bounds.y));
    return { x, y, w, h };
  }

  function nudgeCoordinate(value, direction, snap) {
    if (!direction) return value;
    if (!snap) return value + direction;
    return direction > 0 ? (Math.floor(value / 8) + 1) * 8 : (Math.ceil(value / 8) - 1) * 8;
  }

  function connectedArea(width, height, startX, startY, matches) {
    const seen = new Uint8Array(width * height), queue = new Int32Array(width * height);
    let head = 0, tail = 0;
    queue[tail++] = startY * width + startX;
    seen[startY * width + startX] = 1;
    while (head < tail) {
      const cell = queue[head++], x = cell % width, y = Math.floor(cell / width);
      for (const next of [x > 0 ? cell - 1 : -1, x + 1 < width ? cell + 1 : -1,
        y > 0 ? cell - width : -1, y + 1 < height ? cell + width : -1]) {
        if (next < 0 || seen[next]) continue;
        if (!matches(next % width, Math.floor(next / width))) continue;
        seen[next] = 1; queue[tail++] = next;
      }
    }
    return queue.subarray(0, tail);
  }

  function walkLine(a, b, visit) {
    let x = a.x, y = a.y;
    const dx = Math.abs(b.x - x), dy = -Math.abs(b.y - y);
    const sx = x < b.x ? 1 : -1, sy = y < b.y ? 1 : -1;
    let err = dx + dy;
    while (true) {
      visit(x, y);
      if (x === b.x && y === b.y) break;
      const e2 = err * 2;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  }

  function ellipseOutline(start, end, segment) {
    const bounds = rectangle(start, end);
    const left = bounds.x, top = bounds.y;
    const right = left + bounds.w - 1, bottom = top + bounds.h - 1;
    if (bounds.w === 1 || bounds.h === 1) {
      segment({ x: left, y: top }, { x: right, y: bottom });
      return;
    }
    const cx = (left + right) / 2, cy = (top + bottom) / 2;
    const rx = (right - left) / 2, ry = (bottom - top) / 2;
    const steps = Math.ceil(Math.PI * Math.max(bounds.w, bounds.h));
    let previous = { x: right, y: Math.round(cy) };
    for (let i = 1; i <= steps; i++) {
      const angle = i * 2 * Math.PI / steps;
      const next = { x: Math.round(cx + rx * Math.cos(angle)), y: Math.round(cy + ry * Math.sin(angle)) };
      segment(previous, next);
      previous = next;
    }
  }

  function lineEnd(start, end, shifted, maxX, maxY) {
    if (!shifted) return end;
    const dx = end.x - start.x, dy = end.y - start.y;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (!ax && !ay) return start;
    const axisLimit = 1 + Math.SQRT2;
    if (ax >= ay * axisLimit) return { x: end.x, y: start.y };
    if (ay >= ax * axisLimit) return { x: start.x, y: end.y };
    const sx = Math.sign(dx), sy = Math.sign(dy);
    const xLimit = sx > 0 ? maxX - start.x : start.x;
    const yLimit = sy > 0 ? maxY - start.y : start.y;
    const steps = Math.min(Math.round((ax + ay) / 2), xLimit, yLimit);
    return { x: start.x + sx * steps, y: start.y + sy * steps };
  }

  function ellipseEndpoint(start, raw, shifted, cellMode, width, height, origin) {
    if (!shifted) return raw;
    const a = cellMode ? cellPoint(start, origin) : start;
    const b = cellMode ? cellPoint(raw, origin) : raw;
    const maxX = cellMode ? Math.ceil(width / 8) - 1 : width - 1;
    const maxY = cellMode ? Math.ceil(height / 8) - 1 : height - 1;
    const dx = b.x - a.x, dy = b.y - a.y;
    const sx = Math.sign(dx) || (maxX - a.x >= a.x ? 1 : -1);
    const sy = Math.sign(dy) || (maxY - a.y >= a.y ? 1 : -1);
    const xRoom = sx > 0 ? maxX - a.x : a.x;
    const yRoom = sy > 0 ? maxY - a.y : a.y;
    const radius = Math.min(Math.max(Math.abs(dx), Math.abs(dy)), xRoom, yRoom);
    const end = { x: a.x + sx * radius, y: a.y + sy * radius };
    return cellMode ? { x: origin.x + end.x * 8, y: origin.y + end.y * 8 } : end;
  }

  return { rectangle, cellPoint, selectionRectangle, alignCellSelection, contains, sameSelection, scaleSelection,
    resizedSelection, nudgeCoordinate, connectedArea, walkLine, ellipseOutline, lineEnd, ellipseEndpoint };
})();

window.PIXIE_SELECTION = (() => {
  const { INK, PAPER, ERASABLE_ATTR_FIELDS, layerBit, layerOpaque, layerAttr, layerAttrMask, extraKey, restoreAttrFields,
    writeLayerBit, writeLayerPaper, writeLayerAttr, clearLayerAttr, cellAttributeFields, eraseCellAttributes } = window.PIXIE_LAYER;
  const { alignCellSelection, contains } = window.PIXIE_GEOMETRY;
  const copyPixels = data => ({ ...data, bits: data.bits?.slice(),
    colors: data.colors.slice(), opacity: data.opacity?.slice(), attrPresence: data.attrPresence?.slice() });
  const copyMove = move => move ? {
    source: move.source ? { ...move.source } : null, target: { ...move.target },
    sourceLayer: move.sourceLayer, targetLayer: move.targetLayer,
    data: copyPixels(move.data), scaleSource: move.scaleSource ? copyPixels(move.scaleSource) : null,
    cut: !!move.cut,
  } : null;
  function capture(s, layer, fallbackAttr) {
    const bits = new Uint8Array(s.w * s.h), colors = new Uint8Array(bits.length), opacity = new Uint8Array(bits.length);
    const attrPresence = new Uint8Array(bits.length);
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const i = y * s.w + x;
      const lx = s.x + x - layer.x, ly = s.y + y - layer.y;
      bits[i] = layerBit(layer, lx, ly) ? 1 : 0;
      colors[i] = layerAttr(layer, lx, ly, fallbackAttr);
      opacity[i] = layerOpaque(layer, lx, ly) ? 1 : 0;
      attrPresence[i] = layerAttrMask(layer, lx, ly);
    }
    return { x: s.x, y: s.y, w: s.w, h: s.h, bits, colors, opacity, attrPresence };
  }
  function captureAttributes(bounds, layer, attrFields) {
    const s = alignCellSelection(bounds, layer);
    const colors = new Uint8Array(s.w * s.h / 64), attrPresence = new Uint8Array(colors.length);
    let index = 0;
    for (let y = s.y - layer.y; y < s.y + s.h - layer.y; y += 8) {
      for (let x = s.x - layer.x; x < s.x + s.w - layer.x; x += 8) {
        colors[index] = layerAttr(layer, x, y);
        // A cell always supplies an INK color; the bitmap determines which pixels use it.
        attrPresence[index++] = (cellAttributeFields(layer, x, y) | INK) & attrFields;
      }
    }
    return { ...s, colors, attrPresence, attrFields };
  }
  function clearAttributes(bounds, layer, fields, replacement = null) {
    if (!(fields & ERASABLE_ATTR_FIELDS)) return;
    const s = alignCellSelection(bounds, layer);
    for (let y = s.y - layer.y; y < s.y + s.h - layer.y; y += 8) {
      for (let x = s.x - layer.x; x < s.x + s.w - layer.x; x += 8) {
        if (replacement && contains(replacement, { x: x + layer.x, y: y + layer.y })) continue;
        eraseCellAttributes(layer, x, y, fields);
      }
    }
  }
  function clear(s, layer) {
    for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++)
      writeLayerBit(layer, x - layer.x, y - layer.y, false);
    const left = s.x - layer.x, top = s.y - layer.y;
    const right = left + s.w, bottom = top + s.h;
    for (let y = Math.ceil(top / 8) * 8; y + 8 <= bottom; y += 8) {
      for (let x = Math.ceil(left / 8) * 8; x + 8 <= right; x += 8) {
        writeLayerPaper(layer, x, y, false);
        clearLayerAttr(layer, x, y);
      }
    }
  }
  function stamp(data, x0, y0, layer) {
    if (data.attrFields) {
      let index = 0;
      for (let y = y0 - layer.y; y < y0 + data.h - layer.y; y += 8) {
        for (let x = x0 - layer.x; x < x0 + data.w - layer.x; x += 8) {
          const present = data.attrPresence[index];
          const unset = data.attrFields & ~present;
          if (unset) eraseCellAttributes(layer, x, y, unset);
          writeLayerAttr(layer, x, y, data.colors[index++], present);
          if (present & PAPER) writeLayerPaper(layer, x, y, true);
        }
      }
      return;
    }
    const attributes = data.attrPresence ? new Map() : null;
    for (let y = 0; y < data.h; y++) for (let x = 0; x < data.w; x++) {
      const lx = x0 + x - layer.x, ly = y0 + y - layer.y;
      const i = y * data.w + x;
      const mask = data.attrPresence ? restoreAttrFields(data.attrPresence[i]) : 0xff;
      if (data.opacity[i]) {
        const on = !!data.bits[i];
        writeLayerBit(layer, lx, ly, on);
        writeLayerAttr(layer, lx, ly, data.colors[i], mask | (on ? INK : PAPER));
        if (!on) writeLayerPaper(layer, lx, ly, true);
        attributes?.set(extraKey(lx, ly), null);
      } else if (attributes && mask) {
        const cell = extraKey(lx, ly);
        if (attributes.get(cell) !== null) attributes.set(cell, { x: lx, y: ly, attr: data.colors[i], mask });
      }
    }
    if (attributes) {
      for (const cell of attributes.values()) {
        if (cell) writeLayerAttr(layer, cell.x, cell.y, cell.attr, cell.mask);
      }
    }
  }
  return { copyPixels, copyMove, capture, captureAttributes, clear, clearAttributes, stamp };
})();

window.PIXIE_COMPOSITE = (() => {
  const MAX_W = 256, MAX_H = 192;
  const { INK, PAPER, BRIGHT, offset, attrIndex, layerBit, layerOpaque, layerAttr, layerAttrMask, extraKey,
    writeLayerAttr, writeLayerBit, writeLayerPaper, cloneLayer, cellsWithInkColor, swapCellColorRoles } = window.PIXIE_LAYER;
  const colorWithBright = (code, bright) => {
    const color = code & 7;
    return bright && color ? color + 8 : color;
  };
  function layerForPreview(index, previews, sourceLayers) {
    return previews?.get(index) || sourceLayers[index];
  }
  function brightBelow(layers, layerIndex, background, x, y) {
    for (let i = layerIndex - 1; i >= 0; i--) {
      const layer = layers[i];
      if (!layer.visible) continue;
      const sx = x - layer.x, sy = y - layer.y;
      if (layerAttrMask(layer, sx, sy) & BRIGHT) return !!(layerAttr(layer, sx, sy) & BRIGHT);
    }
    return background >= 8;
  }
  function compositePixels(previews, sourceLayers, background, W, H) {
    const imageColors = new Uint8Array(MAX_W * MAX_H);
    if (background >= 0) imageColors.fill(background);
    const coverage = new Uint8Array(W * H);
    const pixelBright = new Uint8Array(W * H);
    const cellOwner = new Int16Array(768).fill(-1);
    const paperOwner = new Int16Array(768).fill(-1);
    const paperAttr = new Uint8Array(768);
    if (background >= 0) coverage.fill(1);
    for (let index = 0; index < sourceLayers.length; index++) {
      const layer = layerForPreview(index, previews, sourceLayers);
      if (!layer.visible) continue;
      for (let y = 0; y < H; y++) {
        const sy = y - layer.y;
        for (let x = 0; x < W; x++) {
          const sx = x - layer.x;
          const opaque = layerOpaque(layer, sx, sy);
          const setsBright = !!(layerAttrMask(layer, sx, sy) & BRIGHT);
          if (!opaque && !setsBright) continue;
          const attr = layerAttr(layer, sx, sy);
          const pixel = y * W + x, colorIndex = y * MAX_W + x;
          if (setsBright) pixelBright[pixel] = (attr & BRIGHT ? 2 : 1) | (opaque ? 0 : 4);
          const bright = (pixelBright[pixel] & 3) ? !!(pixelBright[pixel] & 2) : background >= 8;
          if (!opaque) {
            // Only an explicitly set BRIGHT affects the color beneath transparent PAPER.
            imageColors[colorIndex] = colorWithBright(imageColors[colorIndex], bright);
            continue;
          }
          const on = layerBit(layer, sx, sy);
          const color = on ? attr & 7 : (attr >> 3) & 7;
          const cell = attrIndex(x, y);
          cellOwner[cell] = index;
          if (!on) {
            paperOwner[cell] = index;
            paperAttr[cell] = (attr & ~BRIGHT) | (bright ? BRIGHT : 0);
          }
          imageColors[colorIndex] = colorWithBright(color, bright);
          coverage[pixel] = 1;
        }
      }
    }
    return { imageColors, coverage, pixelBright, cellOwner, paperOwner, paperAttr };
  }
  function flatten(previews, sourceLayers, background, ignoreTransparency, W, H, colorDistance) {
    const visible = sourceLayers.map((layer, index) => layerForPreview(index, previews, sourceLayers))
      .filter(layer => layer.visible);
    if (visible.length === 1 && visible[0].x === 0 && visible[0].y === 0 &&
        visible[0].paperMask.every(byte => byte === 1) &&
        visible[0].attrMask.every(mask => mask & BRIGHT)) {
      const direct = new Uint8Array(6912);
      direct.set(visible[0].bitmap); direct.set(visible[0].attrs, 6144);
      return direct;
    }
    const { imageColors, coverage, pixelBright, cellOwner, paperOwner, paperAttr } =
      compositePixels(previews, sourceLayers, background, W, H);
    const result = new Uint8Array(6912);
    const counts = new Uint8Array(16);
    for (let cellY = 0; cellY < H; cellY += 8) {
      for (let cellX = 0; cellX < W; cellX += 8) {
        counts.fill(0);
        const used = [];
        let brightMask = 0, emptyBrightMask = 0, brightOverride = false;
        for (let py = cellY; py < cellY + 8; py++) {
          for (let px = cellX; px < cellX + 8; px++) {
            const inside = px < W && py < H;
            const index = py * W + px;
            const covered = inside && coverage[index];
            if (inside) {
              const brightness = pixelBright[index];
              if (covered) {
                brightMask |= brightness & 3;
                if (brightness & 4) brightOverride = true;
              } else emptyBrightMask |= brightness & 3;
            }
            if (ignoreTransparency && !covered) continue;
            const pixel = py * MAX_W + px, color = imageColors[pixel];
            if (!counts[color]) used.push(color);
            counts[color]++;
          }
        }
        brightMask ||= emptyBrightMask;
        let bestScore = Infinity, bestInkUse = Infinity;
        let bestBright = 0, bestInk = 0, bestPaper = 0;
        const cell = attrIndex(cellX, cellY);
        if (cellOwner[cell] >= 0 && paperOwner[cell] === cellOwner[cell] &&
            (!brightOverride || brightMask !== 3)) {
          const attr = paperAttr[cell];
          bestBright = brightOverride ? Number(brightMask === 2) : (attr >> 6) & 1;
          bestInk = attr & 7;
          bestPaper = (attr >> 3) & 7;
        } else {
          // Keep a shared BRIGHT from visible layer pixels. The canvas background only fills gaps.
          const firstBright = brightMask === 2 ? 1 : 0;
          const lastBright = brightMask === 1 ? 0 : 1;
          for (let brightState = firstBright; brightState <= lastBright; brightState++) {
            for (let paperColor = 0; paperColor < 8; paperColor++) {
              const paperCode = brightState && paperColor ? paperColor + 8 : paperColor;
              for (let inkColor = 0; inkColor < 8; inkColor++) {
                const inkCode = brightState && inkColor ? inkColor + 8 : inkColor;
                let score = 0, inkUse = 0;
                for (const color of used) {
                  const paperError = colorDistance[color][paperCode];
                  const inkError = colorDistance[color][inkCode];
                  score += counts[color] * Math.min(paperError, inkError);
                  if (inkError < paperError) inkUse += counts[color];
                  if (score > bestScore) break;
                }
                if (score < bestScore || score === bestScore && inkUse < bestInkUse) {
                  bestScore = score; bestInkUse = inkUse;
                  bestBright = brightState; bestInk = inkColor; bestPaper = paperColor;
                }
              }
            }
          }
        }
        result[6144 + attrIndex(cellX, cellY)] = bestInk | bestPaper << 3 | bestBright << 6;
        const paperCode = bestBright && bestPaper ? bestPaper + 8 : bestPaper;
        const inkCode = bestBright && bestInk ? bestInk + 8 : bestInk;
        for (let py = cellY; py < cellY + 8; py++) {
          for (let px = cellX; px < cellX + 8; px++) {
            if (ignoreTransparency && (px >= W || py >= H || !coverage[py * W + px])) continue;
            const color = imageColors[py * MAX_W + px];
            if (colorDistance[color][inkCode] < colorDistance[color][paperCode])
              result[offset(px, py)] |= 128 >> (px & 7);
          }
        }
      }
    }
    return result;
  }
  function changedScrCells(before, after, W, H, coverage) {
    const changed = new Set();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (coverage && !coverage[y * W + x]) continue;
      const cell = attrIndex(x, y);
      if (changed.has(cell)) continue;
      const beforeAttr = before[6144 + cell], afterAttr = after[6144 + cell];
      const byte = offset(x, y), bit = 128 >> (x & 7);
      const beforeColor = before[byte] & bit ? beforeAttr & INK : (beforeAttr & PAPER) >> 3;
      const afterColor = after[byte] & bit ? afterAttr & INK : (afterAttr & PAPER) >> 3;
      if (beforeColor !== afterColor || ((beforeAttr ^ afterAttr) & BRIGHT)) changed.add(cell);
    }
    return changed;
  }
  function makeColorPaper({ index, color, selection, previews, layers, background, W, H, colorDistance }) {
    const source = layerForPreview(index, previews, layers);
    const cells = cellsWithInkColor(source, color, selection);
    if (!cells.length) return { layer: source, count: 0 };
    const draft = cloneLayer(source);
    for (const cell of cells) swapCellColorRoles(draft, cell);
    if (!source.visible) return { layer: draft, count: cells.length };

    const before = flatten(previews, layers, background, false, W, H, colorDistance);
    const coverage = background < 0 ? compositePixels(previews, layers, background, W, H).coverage : null;
    const replacements = new Map(previews);
    function differences(layer) {
      replacements.set(index, layer);
      const after = flatten(replacements, layers, background, false, W, H, colorDistance);
      return changedScrCells(before, after, W, H, coverage);
    }
    if (!differences(draft).size) return { layer: draft, count: cells.length };

    // Cells in each group cannot overlap the same screen attribute, even on a shifted layer.
    const groups = [[], [], [], []];
    for (const cell of cells) {
      const columnParity = (cell.x >> 3) & 1, rowParity = (cell.y >> 3) & 1;
      groups[columnParity + rowParity * 2].push(cell);
    }
    const result = cloneLayer(source);
    let count = 0;
    for (const group of groups) {
      if (!group.length) continue;
      const trial = cloneLayer(result);
      for (const cell of group) swapCellColorRoles(trial, cell);
      const changed = differences(trial);
      for (const cell of group) {
        const left = source.x + cell.x, top = source.y + cell.y;
        let affectsPreview = false;
        for (let y = Math.max(0, top & ~7); y < H && y < top + 8; y += 8) {
          for (let x = Math.max(0, left & ~7); x < W && x < left + 8; x += 8) {
            if (changed.has(attrIndex(x, y))) affectsPreview = true;
          }
        }
        if (affectsPreview) continue;
        swapCellColorRoles(result, cell);
        count++;
      }
    }
    return count && !differences(result).size ? { layer: result, count } : { layer: source, count: 0 };
  }
  function forEachLayerPixel(layer, visit) {
    for (let y = 0; y < MAX_H; y++) for (let x = 0; x < MAX_W; x++) {
      visit(x + layer.x, y + layer.y, x, y);
    }
    for (const key of layer.extra?.keys() || []) {
      const [cellX, cellY] = key.split(',').map(Number);
      for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        const x = cellX * 8 + col, y = cellY * 8 + row;
        visit(x + layer.x, y + layer.y, x, y);
      }
    }
  }
  function mergeOffscreenPixels(merged, pair, W, H, colorDistance) {
    const inside = (x, y) => x >= 0 && x < W && y >= 0 && y < H;
    const cells = new Map();
    for (const [order, layer] of pair.entries()) {
      forEachLayerPixel(layer, (x, y, sx, sy) => {
        if (inside(x, y)) return;
        const opaque = layerOpaque(layer, sx, sy);
        const setsBright = !!(layerAttrMask(layer, sx, sy) & BRIGHT);
        if (!opaque && !setsBright) return;
        const key = extraKey(x, y);
        if (!cells.has(key)) cells.set(key, []);
        const attr = layerAttr(layer, sx, sy);
        const color = layerBit(layer, sx, sy) ? attr & 7 : attr >> 3 & 7;
        const brightness = setsBright ? (attr & BRIGHT ? 2 : 1) : 0;
        cells.get(key).push({ x, y, color: opaque ? color : -1, brightness, weight: order ? 4 : 1 });
      });
    }
    for (const [key, outside] of cells) {
      const [cellX, cellY] = key.split(',').map(Number);
      const x0 = cellX * 8, y0 = cellY * 8;
      const colors = new Int8Array(64).fill(-1), weights = new Uint8Array(64);
      const brightness = new Uint8Array(64);
      for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        const x = x0 + col, y = y0 + row;
        if (!inside(x, y)) continue;
        const opaque = layerOpaque(merged, x, y);
        const setsBright = !!(layerAttrMask(merged, x, y) & BRIGHT);
        if (!opaque && !setsBright) continue;
        const attr = layerAttr(merged, x, y);
        const color = layerBit(merged, x, y) ? attr & 7 : attr >> 3 & 7;
        const index = row * 8 + col;
        const bright = setsBright && !!(attr & BRIGHT);
        if (setsBright) brightness[index] = bright ? 2 : 1;
        if (opaque) {
          colors[index] = colorWithBright(color, bright);
          weights[index] = 4;
        }
      }
      for (const pixel of outside) {
        const index = (pixel.y - y0) * 8 + pixel.x - x0;
        if (pixel.brightness) brightness[index] = pixel.brightness;
        const bright = brightness[index] === 2;
        if (pixel.color >= 0) {
          colors[index] = colorWithBright(pixel.color, bright);
          weights[index] = pixel.weight;
        } else if (pixel.brightness && colors[index] >= 0) {
          colors[index] = colorWithBright(colors[index], bright);
        }
      }
      let brightMask = 0, emptyBrightMask = 0;
      for (let i = 0; i < 64; i++) {
        if (colors[i] >= 0) brightMask |= brightness[i];
        else emptyBrightMask |= brightness[i];
      }
      brightMask ||= emptyBrightMask;
      let bestScore = Infinity, bestInk = 0, bestPaper = 0, bestBright = 0;
      const firstBright = brightMask === 2 ? 1 : 0;
      const lastBright = brightMask === 1 ? 0 : 1;
      for (let brightState = firstBright; brightState <= lastBright; brightState++) {
        for (let paper = 0; paper < 8; paper++) for (let ink = 0; ink < 8; ink++) {
          const paperCode = brightState && paper ? paper + 8 : paper;
          const inkCode = brightState && ink ? ink + 8 : ink;
          let score = 0;
          for (let i = 0; i < 64; i++) {
            if (colors[i] < 0) continue;
            score += weights[i] * Math.min(colorDistance[colors[i]][paperCode], colorDistance[colors[i]][inkCode]);
          }
          if (score < bestScore) {
            bestScore = score; bestInk = ink; bestPaper = paper; bestBright = brightState;
          }
        }
      }
      const mask = (colors.some(color => color >= 0) ? INK | PAPER : 0) | (brightMask ? BRIGHT : 0);
      writeLayerAttr(merged, x0, y0, bestInk | bestPaper << 3 | bestBright << 6, mask);
      const inkCode = bestBright && bestInk ? bestInk + 8 : bestInk;
      const paperCode = bestBright && bestPaper ? bestPaper + 8 : bestPaper;
      let opaquePaper = 0, transparentPaper = 0;
      for (let i = 0; i < 64; i++) {
        const x = x0 + i % 8, y = y0 + Math.floor(i / 8), opaque = colors[i] >= 0;
        const on = opaque && colorDistance[colors[i]][inkCode] < colorDistance[colors[i]][paperCode];
        writeLayerBit(merged, x, y, on);
        if (!on) { if (opaque) opaquePaper++; else transparentPaper++; }
      }
      writeLayerPaper(merged, x0, y0, opaquePaper > transparentPaper);
    }
  }
  return { layerForPreview, brightBelow, compositePixels, flatten, makeColorPaper, mergeOffscreenPixels };
})();

window.PIXIE_DISPLAY = (() => {
  const MAX_W = 256;
  const { BRIGHT, offset, attrIndex, layerBit, layerOpaque, layerAttr, layerAttrMask } = window.PIXIE_LAYER;

  function topSoloPixel(soloLayers, x, y, background) {
    let color = null, bright = null;
    for (let index = soloLayers.length - 1; index >= 0; index--) {
      const layer = soloLayers[index];
      const sx = x - layer.x, sy = y - layer.y;
      const attr = layerAttr(layer, sx, sy);
      if (bright === null && (layerAttrMask(layer, sx, sy) & BRIGHT)) bright = !!(attr & BRIGHT);
      if (color === null && layerOpaque(layer, sx, sy)) {
        color = layerBit(layer, sx, sy) ? attr & 7 : (attr >> 3) & 7;
      }
      if (color !== null && bright !== null) break;
    }
    if (color === null) return null;
    return color && (bright ?? background >= 8) ? color + 8 : color;
  }

  function renderNormal(ctx, width, height, scr, raw, coverage, zxPreview, paletteRgb) {
    const image = ctx.createImageData(width, height), pixels = image.data;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let rgb;
      if (zxPreview) {
        const attr = scr[6144 + attrIndex(x, y)];
        const on = !!(scr[offset(x, y)] & (128 >> (x & 7)));
        const color = on ? attr & 7 : (attr >> 3) & 7;
        rgb = paletteRgb[attr & 64 && color ? color + 8 : color];
      } else rgb = paletteRgb[raw.imageColors[y * MAX_W + x]];
      const index = (y * width + x) * 4;
      pixels[index] = rgb[0]; pixels[index + 1] = rgb[1]; pixels[index + 2] = rgb[2];
      pixels[index + 3] = coverage && !coverage[y * width + x] ? 0 : 255;
    }
    return image;
  }

  function renderSolo(ctx, width, height, scr, raw, coverage, soloLayers, zxPreview, paletteRgb, background) {
    const image = ctx.createImageData(width, height), pixels = image.data;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const index = y * width + x, pixel = index * 4;
      let color = raw ? raw.imageColors[y * MAX_W + x] : 0;
      if (zxPreview) {
        const attr = scr[6144 + attrIndex(x, y)];
        const bitOn = !!(scr[offset(x, y)] & (128 >> (x & 7)));
        const inkOrPaper = bitOn ? attr & 7 : (attr >> 3) & 7;
        color = attr & 64 && inkOrPaper ? inkOrPaper + 8 : inkOrPaper;
      }
      let rgb = paletteRgb[color];
      let alpha = coverage && !coverage[index] ? 0 : 255;
      const soloColor = topSoloPixel(soloLayers, x, y, background);
      if (soloColor !== null) { rgb = paletteRgb[soloColor]; alpha = 255; }
      const dimmed = soloColor === null;
      pixels[pixel] = dimmed ? Math.round(rgb[0] * 0.28) : rgb[0];
      pixels[pixel + 1] = dimmed ? Math.round(rgb[1] * 0.28) : rgb[1];
      pixels[pixel + 2] = dimmed ? Math.round(rgb[2] * 0.28) : rgb[2];
      pixels[pixel + 3] = alpha;
    }
    return image;
  }

  async function pngBlob(width, height, imageColors, coverage, scr, paletteRgb) {
    const output = document.createElement('canvas');
    output.width = width; output.height = height;
    const context = output.getContext('2d');
    const image = context.createImageData(width, height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let color = imageColors[y * MAX_W + x];
      if (scr) {
        const attr = scr[6144 + attrIndex(x, y)];
        const on = !!(scr[offset(x, y)] & (128 >> (x & 7)));
        const index = on ? attr & 7 : (attr >> 3) & 7;
        color = attr & 64 && index ? index + 8 : index;
      }
      const rgb = paletteRgb[color];
      const index = (y * width + x) * 4;
      image.data[index] = rgb[0]; image.data[index + 1] = rgb[1]; image.data[index + 2] = rgb[2];
      image.data[index + 3] = coverage[y * width + x] ? 255 : 0;
    }
    context.putImageData(image, 0, 0);
    return new Promise(resolve => output.toBlob(resolve, 'image/png'));
  }

  return { topSoloPixel, renderNormal, renderSolo, pngBlob };
})();

window.PIXIE_PROJECT = (() => {
  const MAX_W = 256, MAX_H = 192;
  const { INK, PAPER, BRIGHT, restoreAttrMask } = window.PIXIE_LAYER;
  const validAttrMask = mask => Number.isInteger(mask) && mask >= 0 && mask <= (INK | PAPER | BRIGHT)
    && [INK, PAPER, BRIGHT].every(field => !(mask & field) || (mask & field) === field);
  const offset = (x, y) => ((y & 0xc0) << 5) | ((y & 7) << 8) | ((y & 0x38) << 2) | (x >> 3);
  function bitCount(byte) {
    let count = 0;
    for (; byte; byte &= byte - 1) count++;
    return count;
  }
  function base64(bytes) { return btoa(String.fromCharCode(...bytes)); }
  function decodeBase64(value, length, tr) {
    const bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0));
    if (bytes.length !== length) throw new Error(tr('Invalid layer data size'));
    return bytes;
  }
  function projectText({ width, height, activeLayer, backgroundCode, zxPreview, traceSettings, layers, references }) {
    const lines = [`width = ${width}`, `height = ${height}`, `active = ${activeLayer}`,
      `background = ${backgroundCode}`, `zx_preview = ${zxPreview}`];
    for (const [key, value] of Object.entries(traceSettings)) {
      const name = `trace_${key.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase())}`;
      lines.push(`${name} = ${typeof value === 'string' ? JSON.stringify(value) : value}`);
    }
    for (const layer of layers) {
      lines.push('', '[[layer]]', `name = ${JSON.stringify(layer.name)}`,
        `visible = ${layer.visible}`, `solo = ${!!layer.solo}`, `x = ${layer.x}`, `y = ${layer.y}`,
        `bitmap_base64 = "${base64(layer.bitmap)}"`,
        `attrs_base64 = "${base64(layer.attrs)}"`,
        `paper_mask_base64 = "${base64(layer.paperMask)}"`,
        `attr_mask_base64 = "${base64(layer.attrMask)}"`);
      for (const [key, cell] of layer.extra || []) {
        const [cellX, cellY] = key.split(',').map(Number);
        lines.push('', '[[layer.extra]]', `cell_x = ${cellX}`, `cell_y = ${cellY}`,
          `bitmap_base64 = "${base64(cell.bitmap)}"`, `paper_opaque = ${cell.paperOpaque}`,
          `attr_mask = ${cell.attrMask}`, `attr = ${cell.attr}`);
      }
    }
    for (const reference of references) {
      lines.push('', '[[reference]]', `name = ${JSON.stringify(reference.name)}`,
        `visible = ${reference.visible}`, `opacity = ${reference.opacity}`,
        `x = ${reference.x}`, `y = ${reference.y}`,
        `width = ${reference.width}`, `height = ${reference.height}`,
        `image_data = ${JSON.stringify(reference.dataUrl)}`);
    }
    return lines.join('\n') + '\n';
  }
  function migrateLegacyLayer(layer, mask, extraMasks) {
    // Mixed per-pixel PAPER coverage becomes INK pixels on a layer underneath.
    const paperLayer = { name: `${layer.name} (PAPER)`, visible: layer.visible, solo: layer.solo,
      x: layer.x, y: layer.y, bitmap: new Uint8Array(6144),
      attrs: new Uint8Array(768).fill(0x47), paperMask: new Uint8Array(768), extra: new Map() };
    let needsPaperLayer = false;
    for (let cy = 0; cy < 24; cy++) for (let cx = 0; cx < 32; cx++) {
      const cell = cy * 32 + cx;
      let paperPixels = 0, visiblePaper = 0, hiddenInk = 0;
      const paperRows = new Uint8Array(8);
      for (let row = 0; row < 8; row++) {
        const at = offset(cx * 8, cy * 8 + row);
        const bits = layer.bitmap[at], coverage = mask[at];
        paperRows[row] = ~bits & coverage;
        paperPixels += 8 - bitCount(bits);
        visiblePaper += bitCount(paperRows[row]);
        hiddenInk += bitCount(bits & ~coverage);
        layer.bitmap[at] = bits & coverage;
      }
      if (paperPixels && paperPixels === visiblePaper && !hiddenInk) {
        layer.paperMask[cell] = 1;
      } else if (visiblePaper) {
        needsPaperLayer = true;
        const attr = layer.attrs[cell];
        paperLayer.attrs[cell] = (attr & 64) | ((attr >> 3) & 7);
        for (let row = 0; row < 8; row++)
          paperLayer.bitmap[offset(cx * 8, cy * 8 + row)] = paperRows[row];
      }
    }
    for (const [key, oldMask] of extraMasks) {
      const cell = layer.extra.get(key);
      let paperPixels = 0, visiblePaper = 0, hiddenInk = 0;
      const paperRows = new Uint8Array(8);
      for (let row = 0; row < 8; row++) {
        const bits = cell.bitmap[row], coverage = oldMask[row];
        paperRows[row] = ~bits & coverage;
        paperPixels += 8 - bitCount(bits);
        visiblePaper += bitCount(paperRows[row]);
        hiddenInk += bitCount(bits & ~coverage);
        cell.bitmap[row] = bits & coverage;
      }
      cell.paperOpaque = !!(paperPixels && paperPixels === visiblePaper && !hiddenInk);
      if (!cell.paperOpaque && visiblePaper) {
        needsPaperLayer = true;
        paperLayer.extra.set(key, { bitmap: paperRows,
          paperOpaque: false, attr: (cell.attr & 64) | ((cell.attr >> 3) & 7) });
      }
    }
    return (needsPaperLayer ? [paperLayer, layer] : [layer]).map(restoreAttrMask);
  }
  function parseProject(source, tr, trace) {
    const parsed = { layers: [], references: [] };
    let current = parsed;
    for (const raw of source.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      if (line === '[[layer]]') {
        current = {}; parsed.layers.push(current); continue;
      }
      if (line === '[[layer.extra]]') {
        const layer = parsed.layers.at(-1);
        if (!layer) throw new Error(tr('Unrecognized project line'));
        current = {}; (layer.extra ||= []).push(current); continue;
      }
      if (line === '[[reference]]') {
        current = {}; parsed.references.push(current); continue;
      }
      const match = /^([a-z][a-z0-9_]*)\s*=\s*(.+)$/.exec(line);
      if (!match) throw new Error(tr('Unrecognized project line'));
      const value = match[2];
      current[match[1]] = value.startsWith('"') ? JSON.parse(value)
        : value === 'true' ? true : value === 'false' ? false : Number(value);
    }
    if (!parsed.layers.length || parsed.layers.length > 128 ||
        !Number.isInteger(parsed.active) || parsed.active < 0 || parsed.active >= parsed.layers.length) {
      throw new Error(tr('Unsupported layer project'));
    }
    const width = parsed.width === undefined ? MAX_W : parsed.width;
    const height = parsed.height === undefined ? MAX_H : parsed.height;
    if (!Number.isInteger(width) || width < 1 || width > MAX_W ||
        !Number.isInteger(height) || height < 1 || height > MAX_H)
      throw new Error(tr('Invalid document size'));
    const background = parsed.background === undefined ? 0 : parsed.background;
    if (!Number.isInteger(background) || background < -1 || background > 15)
      throw new Error(tr('Invalid background color'));
    if (typeof parsed.zx_preview !== 'boolean')
      throw new Error(tr('Invalid ZX preview setting'));
    const loaded = [];
    let activeLoaded = 0;
    for (const [index, item] of parsed.layers.entries()) {
      if (typeof item.name !== 'string' || typeof item.visible !== 'boolean' ||
          (item.solo !== undefined && typeof item.solo !== 'boolean') ||
          (item.solo && !item.visible) ||
          !Number.isInteger(item.x) || !Number.isInteger(item.y)) {
        throw new Error(tr('Invalid layer properties'));
      }
      const bitmap = decodeBase64(item.bitmap_base64, 6144, tr);
      const attrs = decodeBase64(item.attrs_base64, 768, tr);
      const legacy = item.paper_mask_base64 === undefined;
      const paperMask = legacy ? new Uint8Array(768) : decodeBase64(item.paper_mask_base64, 768, tr);
      const attrMask = item.attr_mask_base64 === undefined ? null : decodeBase64(item.attr_mask_base64, 768, tr);
      if (paperMask.some(value => value > 1) || attrMask?.some(value => value !== 1 && !validAttrMask(value)))
        throw new Error(tr('Invalid layer properties'));
      const extra = new Map();
      const extraMasks = new Map();
      for (const cell of item.extra || []) {
        if (!Number.isInteger(cell.cell_x) || !Number.isInteger(cell.cell_y) ||
            !Number.isInteger(cell.attr) || cell.attr < 0 || cell.attr > 127 ||
            cell.cell_x >= 0 && cell.cell_x < 32 && cell.cell_y >= 0 && cell.cell_y < 24)
          throw new Error(tr('Invalid layer properties'));
        const key = `${cell.cell_x},${cell.cell_y}`;
        if (extra.has(key)) throw new Error(tr('Invalid layer properties'));
        if (!legacy && typeof cell.paper_opaque !== 'boolean')
          throw new Error(tr('Invalid layer properties'));
        if (cell.attr_mask !== undefined && !validAttrMask(cell.attr_mask))
          throw new Error(tr('Invalid layer properties'));
        if (attrMask && cell.attr_mask === undefined && typeof cell.attr_present !== 'boolean')
          throw new Error(tr('Invalid layer properties'));
        extra.set(key, { bitmap: decodeBase64(cell.bitmap_base64, 8, tr),
          paperOpaque: legacy ? false : cell.paper_opaque, attrMask: cell.attr_mask,
          attrPresent: cell.attr_present, attr: cell.attr });
        if (legacy) extraMasks.set(key, decodeBase64(cell.mask_base64 || cell.bitmap_base64, 8, tr));
      }
      const layer = { name: item.name, visible: item.visible, solo: item.solo ?? false,
        x: item.x, y: item.y, bitmap, attrs, paperMask, attrMask, extra };
      if (legacy) {
        let mask;
        if (item.mask_base64 === undefined) {
          mask = index === 0 ? new Uint8Array(6144).fill(0xff) : bitmap.slice();
          if (index !== 0) for (let cy = 0; cy < 24; cy++) for (let cx = 0; cx < 32; cx++) {
            if (!((attrs[cy * 32 + cx] >> 3) & 7)) continue;
            for (let row = 0; row < 8; row++) mask[offset(cx * 8, cy * 8 + row)] = 0xff;
          }
        } else mask = decodeBase64(item.mask_base64, 6144, tr);
        loaded.push(...migrateLegacyLayer(layer, mask, extraMasks));
      } else loaded.push(restoreAttrMask(layer));
      if (index === parsed.active) activeLoaded = loaded.length - 1;
    }
    const loadedReferences = parsed.references.map(item => {
      if (typeof item.name !== 'string' || typeof item.visible !== 'boolean' ||
          !Number.isFinite(item.opacity) || item.opacity < 0 || item.opacity > 1 ||
          !Number.isFinite(item.x) || !Number.isFinite(item.y) ||
          !Number.isFinite(item.width) || item.width <= 0 ||
          !Number.isFinite(item.height) || item.height <= 0 ||
          typeof item.image_data !== 'string' || !/^data:image\/[a-z0-9.+-]+;base64,/i.test(item.image_data))
        throw new Error(tr('Invalid reference image properties'));
      return { name: item.name, visible: item.visible, opacity: item.opacity,
        x: item.x, y: item.y, width: item.width, height: item.height, dataUrl: item.image_data };
    });
    const storedTrace = {};
    for (const key of Object.keys(trace.defaults)) {
      const name = `trace_${key.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase())}`;
      if (parsed[name] !== undefined) storedTrace[key] = parsed[name];
    }
    return { layers: loaded, references: loadedReferences, activeLayer: activeLoaded,
      background, zxPreview: parsed.zx_preview, width, height,
      traceSettings: trace.normalize(storedTrace) };
  }
  return { projectText, parseProject, migrateLegacyLayer };
})();

window.PIXIE_DRAW = (() => {
  const { INK, ATTR_FIELDS, layerAttr, layerBit, layerOpaque, cellAttributeFields } = window.PIXIE_LAYER;
  const { rectangle, cellPoint, walkLine, ellipseOutline, connectedArea } = window.PIXIE_GEOMETRY;
  function create({ getState, setBit, paintAttrCell, paintAttributeBlock, remember }) {
    function paintPixel(x, y, on) {
      setBit(x, y, on);
      if (on) paintAttrCell(x, y);
    }
    function paintBrush(x, y, on, forcedShape) {
      const { strokeWidth, brushShape } = getState();
      const shape = forcedShape ?? brushShape;
      const offset = Math.floor((strokeWidth - 1) / 2);
      const center = (strokeWidth - 1) / 2;
      const radiusSquared = (strokeWidth / 2) ** 2;
      if (shape === 'spray') {
        const dots = Math.max(1, Math.round(strokeWidth / 8));
        for (let i = 0; i < dots; i++) {
          let dx, dy;
          do {
            dx = Math.floor(Math.random() * strokeWidth);
            dy = Math.floor(Math.random() * strokeWidth);
          } while ((dx - center) ** 2 + (dy - center) ** 2 > radiusSquared);
          paintPixel(x - offset + dx, y - offset + dy, on);
        }
        return;
      }
      for (let dy = 0; dy < strokeWidth; dy++) {
        for (let dx = 0; dx < strokeWidth; dx++) {
          const distance = (dx - center) ** 2 + (dy - center) ** 2;
          if (shape !== 'square' && distance > radiusSquared) continue;
          paintPixel(x - offset + dx, y - offset + dy, on);
        }
      }
    }
    function brushLine(a, b, on) {
      walkLine(a, b, (x, y) => paintBrush(x, y, on));
    }
    function line(a, b, on, shape = 'square') {
      walkLine(a, b, (x, y) => paintBrush(x, y, on, shape));
    }
    function paintShape(action, start, end, on) {
      if (action === 'line') { line(start, end, on); return; }
      if (action === 'ellipse') { ellipseOutline(start, end, (a, b) => line(a, b, on, 'circle')); return; }
      const rect = rectangle(start, end);
      if (action === 'fill-rect') {
        const { strokeWidth } = getState();
        const offset = Math.floor((strokeWidth - 1) / 2);
        for (let y = rect.y - offset; y < rect.y + rect.h + strokeWidth - offset - 1; y++) {
          for (let x = rect.x - offset; x < rect.x + rect.w + strokeWidth - offset - 1; x++)
            paintPixel(x, y, on);
        }
      } else {
        const left = rect.x, right = rect.x + rect.w - 1;
        const top = rect.y, bottom = rect.y + rect.h - 1;
        line({ x: left, y: top }, { x: right, y: top }, on);
        line({ x: right, y: top }, { x: right, y: bottom }, on);
        line({ x: right, y: bottom }, { x: left, y: bottom }, on);
        line({ x: left, y: bottom }, { x: left, y: top }, on);
      }
    }
    function paintAttributeShape(action, start, end, on = true) {
      const { layer } = getState();
      const a = cellPoint(start, layer), b = cellPoint(end, layer);
      const paint = (x, y) => paintAttributeBlock(layer.x + x * 8, layer.y + y * 8, on);
      const cellLine = (first, last) => walkLine(first, last, paint);
      if (action === 'line') { cellLine(a, b); return; }
      if (action === 'ellipse') { ellipseOutline(a, b, cellLine); return; }
      const rect = rectangle(a, b);
      if (action === 'fill-rect') {
        for (let y = rect.y; y < rect.y + rect.h; y++) {
          for (let x = rect.x; x < rect.x + rect.w; x++) paint(x, y);
        }
      } else {
        const left = rect.x, right = rect.x + rect.w - 1;
        const top = rect.y, bottom = rect.y + rect.h - 1;
        cellLine({ x: left, y: top }, { x: right, y: top });
        cellLine({ x: right, y: top }, { x: right, y: bottom });
        cellLine({ x: right, y: bottom }, { x: left, y: bottom });
        cellLine({ x: left, y: bottom }, { x: left, y: top });
      }
    }
    function fillArea(point, forceErase, previousSelection) {
      const { layer, width, height, attrMode, attrFields } = getState();
      const sx = point.x - layer.x, sy = point.y - layer.y;
      if (attrMode) {
        const fields = forceErase ? ATTR_FIELDS : attrFields;
        if (!fields) return;
        const left = Math.floor(-layer.x / 8), top = Math.floor(-layer.y / 8);
        const columns = Math.floor((width - 1 - layer.x) / 8) - left + 1;
        const rows = Math.floor((height - 1 - layer.y) / 8) - top + 1;
        const startX = Math.floor(sx / 8) - left, startY = Math.floor(sy / 8) - top;
        const keyAt = (x, y) => {
          const present = (cellAttributeFields(layer, x, y) | INK) & fields;
          return (present << 8) | (layerAttr(layer, x, y) & present);
        };
        const source = keyAt(sx, sy);
        const queue = connectedArea(columns, rows, startX, startY,
          (x, y) => keyAt((left + x) * 8, (top + y) * 8) === source);
        remember(previousSelection);
        for (const cell of queue) {
          const x = cell % columns, y = Math.floor(cell / columns);
          paintAttributeBlock(layer.x + (left + x) * 8, layer.y + (top + y) * 8,
            !forceErase);
        }
        return;
      }
      const keyAt = (x, y) => {
        const localX = x - layer.x, localY = y - layer.y;
        if (!layerOpaque(layer, localX, localY)) return -1;
        const value = layerAttr(layer, localX, localY);
        const color = layerBit(layer, localX, localY) ? value & 7 : value >> 3 & 7;
        return color && value & 64 ? color + 8 : color;
      };
      const source = keyAt(point.x, point.y);
      const queue = connectedArea(width, height, point.x, point.y, (x, y) => keyAt(x, y) === source);
      remember(previousSelection);
      for (const cell of queue) {
        const x = cell % width, y = Math.floor(cell / width);
        paintPixel(x, y, !forceErase);
      }
    }
    return { paintBrush, brushLine, line, paintShape, paintAttributeShape, fillArea };
  }
  return { create };
})();
