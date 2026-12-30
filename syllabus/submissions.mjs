import { driveToken, uploadPdf } from "./drive.mjs";

const maxBytes = 10 * 1024 * 1024;
const reply = (body, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store" }
});

export async function upload(request, env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN) {
    return reply({ error: "The site owner needs to connect Google Drive before uploads can start." }, 503);
  }
  if (request.headers.get("Content-Type") !== "application/pdf" || !request.body) {
    return reply({ error: "Choose a PDF file." }, 415);
  }
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return reply({ error: "Choose a PDF up to 10 MB." }, 413);
    }
    chunks.push(value);
  }
  const file = new Blob(chunks);
  const header = await file.slice(0, 8).text();
  const tail = await file.slice(-1024).text();
  if (!header.startsWith("%PDF-") || !tail.trimEnd().endsWith("%%EOF")) {
    return reply({ error: "This file does not appear to be a valid PDF." }, 415);
  }
  try {
    const token = await driveToken(env);
    const id = await uploadPdf(token, env.REVIEW_FOLDER, file);
    // The periodic Drive scan recovers uploads if queue delivery fails.
    await env.REVIEWS.send({ id }).catch(() => console.error("Review queue unavailable"));
    return reply({ id }, 201);
  } catch {
    return reply({ error: "Google Drive could not confirm the upload. Try again later." }, 503);
  }
}
