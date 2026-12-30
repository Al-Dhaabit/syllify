import { DOCX, PDF, validDocument } from "./formats.mjs";
import { driveToken, uploadDocument } from "./drive.mjs";

const maxBytes = 10 * 1024 * 1024;
const reply = (body, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store" }
});

export async function upload(request, env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN) {
    return reply({ error: "The site owner needs to connect Google Drive before uploads can start." }, 503);
  }
  const type = request.headers.get("Content-Type");
  if (![PDF, DOCX].includes(type) || !request.body) {
    return reply({ error: "Choose a PDF or DOCX file." }, 415);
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
      return reply({ error: "Choose a file up to 10 MB." }, 413);
    }
    chunks.push(value);
  }
  const file = new Blob(chunks, { type });
  if (!(await validDocument(file))) {
    return reply({ error: "Invalid PDF or DOCX file." }, 415);
  }
  try {
    const token = await driveToken(env);
    const id = await uploadDocument(token, env.REVIEW_FOLDER, file);
    // The periodic Drive scan recovers uploads if queue delivery fails.
    await env.REVIEWS.send({ id }).catch(() => console.error("Review queue unavailable"));
    return reply({ id }, 201);
  } catch {
    return reply({ error: "Google Drive could not confirm the upload. Try again later." }, 503);
  }
}
