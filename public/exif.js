// Pure-JS Binary EXIF 2.3 + GPS Metadata Writer for JPEG (APP1) and PNG (eXIf)
// Embeds standard GPS coordinates (Lat, Lng, Altitude, Accuracy, Heading, UTC Timestamp)
// plus Camera EXIF tags (DateTimeOriginal, Shutter, FNumber, ISO, EV, WhiteBalance)
// so Apple Photos, Google Photos, macOS, Windows, and ExifTool read full geo-data natively.

const TYPE_BYTE = 1;       // 1 byte
const TYPE_ASCII = 2;      // 1 byte (null-terminated)
const TYPE_SHORT = 3;      // 2 bytes (uint16)
const TYPE_LONG = 4;       // 4 bytes (uint32)
const TYPE_RATIONAL = 5;   // 8 bytes (2 x uint32)
const TYPE_UNDEFINED = 7;  // 1 byte
const TYPE_SRATIONAL = 10; // 8 bytes (2 x int32)

const TYPE_SIZES = {
  [TYPE_BYTE]: 1,
  [TYPE_ASCII]: 1,
  [TYPE_SHORT]: 2,
  [TYPE_LONG]: 4,
  [TYPE_RATIONAL]: 8,
  [TYPE_UNDEFINED]: 1,
  [TYPE_SRATIONAL]: 8,
};

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatExifDateTime(date) {
  return `${date.getFullYear()}:${pad2(date.getMonth() + 1)}:${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function formatGpsDateStamp(date) {
  return `${date.getUTCFullYear()}:${pad2(date.getUTCMonth() + 1)}:${pad2(date.getUTCDate())}`;
}

function degToDmsRationals(absDeg) {
  let total = Math.max(0, Math.round(absDeg * 3600 * 10000));
  const d = Math.floor(total / (3600 * 10000));
  total -= d * 3600 * 10000;
  const m = Math.floor(total / (60 * 10000));
  const secTenThousandths = total - m * 60 * 10000;
  return [
    [d, 1],
    [m, 1],
    [secTenThousandths, 10000]
  ];
}

function asciiBytes(str) {
  const enc = new TextEncoder();
  const raw = enc.encode(str);
  const out = new Uint8Array(raw.length + 1);
  out.set(raw, 0);
  out[raw.length] = 0; // null terminator required by TIFF ASCII
  return out;
}

function encodeEntryPayload(type, values) {
  if (type === TYPE_ASCII) {
    const bytes = asciiBytes(String(values));
    return { count: bytes.length, bytes };
  }
  if (type === TYPE_BYTE || type === TYPE_UNDEFINED) {
    const bytes = values instanceof Uint8Array ? values : new Uint8Array(values);
    return { count: bytes.length, bytes };
  }
  const arr = Array.isArray(values) && (type !== TYPE_RATIONAL && type !== TYPE_SRATIONAL ? true : Array.isArray(values[0]))
    ? values
    : [values];
  const unit = TYPE_SIZES[type];
  const buf = new ArrayBuffer(arr.length * unit);
  const view = new DataView(buf);

  arr.forEach((v, idx) => {
    const off = idx * unit;
    if (type === TYPE_SHORT) {
      view.setUint16(off, v, true);
    } else if (type === TYPE_LONG) {
      view.setUint32(off, v >>> 0, true);
    } else if (type === TYPE_RATIONAL) {
      view.setUint32(off, v[0] >>> 0, true);
      view.setUint32(off + 4, Math.max(1, v[1]) >>> 0, true);
    } else if (type === TYPE_SRATIONAL) {
      view.setInt32(off, v[0] | 0, true);
      view.setInt32(off + 4, (v[1] | 0) || 1, true);
    }
  });

  return { count: arr.length, bytes: new Uint8Array(buf) };
}

function layoutIfdBlock(entries, baseOffset) {
  const sorted = [...entries].sort((a, b) => a.tag - b.tag);
  const tableSize = 2 + sorted.length * 12 + 4;
  let dataOffset = baseOffset + tableSize;
  if (dataOffset % 2 !== 0) dataOffset += 1;

  const prepared = sorted.map(e => {
    const { count, bytes } = encodeEntryPayload(e.type, e.value);
    let valueOffset = null;
    if (bytes.length > 4) {
      valueOffset = dataOffset;
      dataOffset += bytes.length;
      if (dataOffset % 2 !== 0) dataOffset += 1;
    }
    return { tag: e.tag, type: e.type, count, bytes, valueOffset };
  });

  const totalSize = dataOffset - baseOffset;
  return {
    totalSize,
    writeInto(view, outBytes) {
      view.setUint16(baseOffset, prepared.length, true);
      prepared.forEach((p, idx) => {
        const eOff = baseOffset + 2 + idx * 12;
        view.setUint16(eOff, p.tag, true);
        view.setUint16(eOff + 2, p.type, true);
        view.setUint32(eOff + 4, p.count, true);
        if (p.valueOffset !== null) {
          view.setUint32(eOff + 8, p.valueOffset, true);
          outBytes.set(p.bytes, p.valueOffset);
        } else {
          outBytes.fill(0, eOff + 8, eOff + 12);
          outBytes.set(p.bytes, eOff + 8);
        }
      });
      // Next IFD offset = 0
      view.setUint32(baseOffset + 2 + prepared.length * 12, 0, true);
    }
  };
}

/**
 * Builds a complete little-endian TIFF/EXIF byte buffer containing camera settings and GPS coordinates.
 */
export function buildExifTiffBytes({ date = new Date(), camera = {}, gps = null } = {}) {
  const dtStr = formatExifDateTime(date);
  const hasGps = Boolean(
    gps &&
    typeof gps.latitude === 'number' && Number.isFinite(gps.latitude) &&
    typeof gps.longitude === 'number' && Number.isFinite(gps.longitude)
  );

  // Prepare Exif SubIFD entries
  const exifEntries = [
    { tag: 0x9000, type: TYPE_UNDEFINED, value: new Uint8Array([0x30, 0x32, 0x33, 0x32]) }, // ExifVersion "0232"
    { tag: 0x9003, type: TYPE_ASCII, value: dtStr }, // DateTimeOriginal
    { tag: 0x9004, type: TYPE_ASCII, value: dtStr }, // DateTimeDigitized
  ];

  if (typeof camera.apertureF === 'number' && camera.apertureF > 0) {
    exifEntries.push({ tag: 0x829D, type: TYPE_RATIONAL, value: [Math.round(camera.apertureF * 100), 100] });
  }
  if (typeof camera.shutterSec === 'number' && camera.shutterSec > 0) {
    if (camera.shutterSec >= 1) {
      exifEntries.push({ tag: 0x829A, type: TYPE_RATIONAL, value: [Math.round(camera.shutterSec * 100), 100] });
    } else {
      exifEntries.push({ tag: 0x829A, type: TYPE_RATIONAL, value: [1, Math.max(1, Math.round(1 / camera.shutterSec))] });
    }
  }
  if (typeof camera.iso === 'number' && camera.iso > 0) {
    exifEntries.push({ tag: 0x8827, type: TYPE_SHORT, value: Math.min(65535, Math.round(camera.iso)) });
  }
  if (typeof camera.ev === 'number') {
    exifEntries.push({ tag: 0x9204, type: TYPE_SRATIONAL, value: [Math.round(camera.ev * 100), 100] });
  }
  if (typeof camera.wbAuto === 'boolean') {
    exifEntries.push({ tag: 0xA403, type: TYPE_SHORT, value: camera.wbAuto ? 0 : 1 });
  }
  if (typeof camera.width === 'number' && camera.width > 0) {
    exifEntries.push({ tag: 0xA002, type: TYPE_LONG, value: camera.width });
  }
  if (typeof camera.height === 'number' && camera.height > 0) {
    exifEntries.push({ tag: 0xA003, type: TYPE_LONG, value: camera.height });
  }

  // Prepare GPS Info SubIFD entries
  const gpsEntries = [];
  if (hasGps) {
    const lat = gps.latitude;
    const lng = gps.longitude;
    const gpsTime = gps.timestamp ? new Date(gps.timestamp) : date;

    gpsEntries.push(
      { tag: 0x0000, type: TYPE_BYTE, value: new Uint8Array([2, 3, 0, 0]) },
      { tag: 0x0001, type: TYPE_ASCII, value: lat >= 0 ? 'N' : 'S' },
      { tag: 0x0002, type: TYPE_RATIONAL, value: degToDmsRationals(Math.abs(lat)) },
      { tag: 0x0003, type: TYPE_ASCII, value: lng >= 0 ? 'E' : 'W' },
      { tag: 0x0004, type: TYPE_RATIONAL, value: degToDmsRationals(Math.abs(lng)) },
      {
        tag: 0x0007,
        type: TYPE_RATIONAL,
        value: [
          [gpsTime.getUTCHours(), 1],
          [gpsTime.getUTCMinutes(), 1],
          [gpsTime.getUTCSeconds(), 1]
        ]
      },
      { tag: 0x001D, type: TYPE_ASCII, value: formatGpsDateStamp(gpsTime) }
    );

    if (typeof gps.altitude === 'number' && Number.isFinite(gps.altitude)) {
      gpsEntries.push(
        { tag: 0x0005, type: TYPE_BYTE, value: new Uint8Array([gps.altitude < 0 ? 1 : 0]) },
        { tag: 0x0006, type: TYPE_RATIONAL, value: [Math.round(Math.abs(gps.altitude) * 100), 100] }
      );
    }

    if (typeof gps.heading === 'number' && Number.isFinite(gps.heading) && gps.heading >= 0) {
      gpsEntries.push(
        { tag: 0x0010, type: TYPE_ASCII, value: 'T' },
        { tag: 0x0011, type: TYPE_RATIONAL, value: [Math.round((gps.heading % 360) * 100), 100] }
      );
    }

    if (typeof gps.accuracy === 'number' && Number.isFinite(gps.accuracy) && gps.accuracy > 0) {
      gpsEntries.push({ tag: 0x001F, type: TYPE_RATIONAL, value: [Math.round(gps.accuracy * 100), 100] });
    }
  }

  // First pass to compute exact sub-IFD offsets
  const ifd0Offset = 8;
  const dummyIfd0Entries = [
    { tag: 0x010F, type: TYPE_ASCII, value: 'Lens Pro' },
    { tag: 0x0110, type: TYPE_ASCII, value: 'Lens Pro Vision' },
    { tag: 0x0112, type: TYPE_SHORT, value: 1 }, // Normal top-left orientation
    { tag: 0x0131, type: TYPE_ASCII, value: 'Lens Pro Vision Web' },
    { tag: 0x0132, type: TYPE_ASCII, value: dtStr },
    { tag: 0x8769, type: TYPE_LONG, value: 0 }
  ];
  if (hasGps) {
    dummyIfd0Entries.push({ tag: 0x8825, type: TYPE_LONG, value: 0 });
  }

  const pass0 = layoutIfdBlock(dummyIfd0Entries, ifd0Offset);
  const exifIfdOffset = ifd0Offset + pass0.totalSize;
  const exifBlock = layoutIfdBlock(exifEntries, exifIfdOffset);
  const gpsIfdOffset = exifIfdOffset + exifBlock.totalSize;
  const gpsBlock = hasGps ? layoutIfdBlock(gpsEntries, gpsIfdOffset) : { totalSize: 0, writeInto() {} };

  // Final IFD0 with exact ExifIFD and GPSInfoIFD offsets
  const finalIfd0Entries = dummyIfd0Entries.map(e => {
    if (e.tag === 0x8769) return { ...e, value: exifIfdOffset };
    if (e.tag === 0x8825) return { ...e, value: gpsIfdOffset };
    return e;
  });
  const ifd0Block = layoutIfdBlock(finalIfd0Entries, ifd0Offset);

  const totalLen = gpsIfdOffset + gpsBlock.totalSize;
  const buf = new ArrayBuffer(totalLen);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  // Little-endian TIFF header ("II", 42, offset 8)
  out[0] = 0x49; out[1] = 0x49;
  view.setUint16(2, 0x002A, true);
  view.setUint32(4, ifd0Offset, true);

  ifd0Block.writeInto(view, out);
  exifBlock.writeInto(view, out);
  if (hasGps) gpsBlock.writeInto(view, out);

  return out;
}

function dataUrlToBytes(dataUrl) {
  const commaIdx = dataUrl.indexOf(',');
  const header = dataUrl.slice(0, commaIdx);
  const b64 = dataUrl.slice(commaIdx + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { header, bytes };
}

function bytesToDataUrl(header, bytes) {
  const CHUNK = 0x8000;
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return `${header},${btoa(bin)}`;
}

/**
 * Injects EXIF + GPS metadata into a JPEG (APP1 segment) or PNG (eXIf chunk) data URL.
 */
export function embedMetadataInDataUrl(dataUrl, metadataOpts) {
  try {
    const tiffBytes = buildExifTiffBytes(metadataOpts);
    const { header, bytes } = dataUrlToBytes(dataUrl);

    // JPEG: SOI (FF D8) -> insert APP1 (FF E1 <len> "Exif\0\0" <tiffBytes>)
    if (bytes[0] === 0xFF && bytes[1] === 0xD8) {
      const exifPrefix = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]); // "Exif\0\0"
      const app1PayloadLen = 2 + exifPrefix.length + tiffBytes.length;
      if (app1PayloadLen > 0xFFFF) return dataUrl;

      // Strip any pre-existing APP1 Exif segment so there is only one authoritative EXIF block
      let scan = 2;
      if (bytes[scan] === 0xFF && bytes[scan + 1] === 0xE0) {
        const app0Len = (bytes[scan + 2] << 8) | bytes[scan + 3];
        scan += 2 + app0Len;
      }
      let restStart = scan;
      if (
        bytes[restStart] === 0xFF &&
        bytes[restStart + 1] === 0xE1 &&
        bytes[restStart + 4] === 0x45 &&
        bytes[restStart + 5] === 0x78 &&
        bytes[restStart + 6] === 0x69 &&
        bytes[restStart + 7] === 0x66
      ) {
        const oldApp1Len = (bytes[restStart + 2] << 8) | bytes[restStart + 3];
        restStart += 2 + oldApp1Len;
      }

      const app1SegLen = 2 + app1PayloadLen; // FF E1 + 2-byte length + Exif\0\0 + tiff
      const out = new Uint8Array(scan + app1SegLen + (bytes.length - restStart));
      out.set(bytes.subarray(0, scan), 0);
      let ptr = scan;
      out[ptr++] = 0xFF;
      out[ptr++] = 0xE1;
      out[ptr++] = (app1PayloadLen >> 8) & 0xFF;
      out[ptr++] = app1PayloadLen & 0xFF;
      out.set(exifPrefix, ptr);
      ptr += exifPrefix.length;
      out.set(tiffBytes, ptr);
      ptr += tiffBytes.length;
      out.set(bytes.subarray(restStart), ptr);
      return bytesToDataUrl(header, out);
    }

    // PNG: 8-byte signature + IHDR chunk -> insert eXIf chunk right after IHDR
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) {
      const ihdrDataLen = ((bytes[8] << 24) | (bytes[9] << 16) | (bytes[10] << 8) | bytes[11]) >>> 0;
      const insertPos = 8 + 4 + 4 + ihdrDataLen + 4; // right after IHDR CRC
      const chunkLen = 4 + 4 + tiffBytes.length + 4;
      const chunk = new Uint8Array(chunkLen);
      const cView = new DataView(chunk.buffer);
      cView.setUint32(0, tiffBytes.length, false); // PNG uses big-endian
      chunk[4] = 0x65; chunk[5] = 0x58; chunk[6] = 0x49; chunk[7] = 0x66; // "eXIf"
      chunk.set(tiffBytes, 8);
      const crc = crc32(chunk.subarray(4, 8 + tiffBytes.length));
      cView.setUint32(8 + tiffBytes.length, crc, false);

      const out = new Uint8Array(bytes.length + chunkLen);
      out.set(bytes.subarray(0, insertPos), 0);
      out.set(chunk, insertPos);
      out.set(bytes.subarray(insertPos), insertPos + chunkLen);
      return bytesToDataUrl(header, out);
    }
  } catch (_) {
    // Fallback cleanly to unmodified image if encoding fails
  }
  return dataUrl;
}
