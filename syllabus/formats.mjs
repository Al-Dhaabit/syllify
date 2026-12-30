export const PDF = "application/pdf";
export const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const extension = type => type === DOCX ? "docx" : "pdf";

// Inspect the ZIP directory without inflating untrusted attachments.
function wordDocument(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (bytes.length < 22 || view.getUint32(0, true) !== 0x04034b50) return false;
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || end + 22 + view.getUint16(end + 20, true) !== bytes.length) return false;
  let pos = view.getUint32(end + 16, true);
  let total = 0;
  const entries = new Set();
  const decoder = new TextDecoder();
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    if (pos + 46 > end || view.getUint32(pos, true) !== 0x02014b50) return false;
    const length = view.getUint16(pos + 28, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + length));
    total += view.getUint32(pos + 24, true);
    if (total > 64 * 1024 * 1024 || entries.has(name) || name.endsWith("vbaProject.bin") ||
        view.getUint16(pos + 8, true) & 1) return false;
    entries.add(name);
    pos += 46 + length + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true);
  }
  return pos === end && entries.has("[Content_Types].xml") && entries.has("word/document.xml");
}

export async function validDocument(file) {
  if (file.type === DOCX) return wordDocument(new Uint8Array(await file.arrayBuffer()));
  return file.type === PDF && (await file.slice(0, 8).text()).startsWith("%PDF-") &&
    (await file.slice(-1024).text()).trimEnd().endsWith("%%EOF");
}
