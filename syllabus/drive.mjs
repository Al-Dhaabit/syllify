import { PDF, DOCX, extension } from "./formats.mjs";
import { newer, semester } from "./term.mjs";
import { review } from "./review.mjs";

const filesUrl = "https://www.googleapis.com/drive/v3/files";
const fields = "id,name,createdTime,md5Checksum,mimeType";

export async function driveToken(env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN) {
    throw new Error("Google Drive authorization required");
  }
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_REFRESH_TOKEN,
      grant_type: "refresh_token"
    })
  });
  if (!response.ok) throw new Error("Drive authorization failed");
  return (await response.json()).access_token;
}

async function drive(token, url, options = {}) {
  const response = await fetch(url, {
    ...options, headers: { ...options.headers, Authorization: "Bearer " + token }
  });
  if (!response.ok) throw new Error("Drive request failed");
  return response;
}

export async function uploadDocument(token, folder, file) {
  const boundary = crypto.randomUUID();
  const metadata = { name: crypto.randomUUID() + "." + extension(file.type), parents: [folder], mimeType: file.type };
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: ${file.type}\r\n\r\n`,
    file, `\r\n--${boundary}--\r\n`
  ]);
  const response = await drive(token, "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + boundary }, body
  });
  return (await response.json()).id;
}

async function listFiles(token, folder) {
  const files = [];
  let pageToken;
  do {
    const params = new URLSearchParams({
      q: `'${folder}' in parents and trashed = false and (mimeType = '${PDF}' or mimeType = '${DOCX}')`,
      fields: `nextPageToken,incompleteSearch,files(${fields})`,
      pageSize: "100"
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await (await drive(token, filesUrl + "?" + params)).json();
    if (page.incompleteSearch || !Array.isArray(page.files)) throw new Error("Incomplete Drive listing");
    files.push(...page.files.filter(file => file.md5Checksum));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return files;
}

async function fileMetadata(token, id) {
  return (await drive(token, filesUrl + "/" + id + "?fields=" + fields + ",parents,trashed")).json();
}

async function currentCourse(db, course) {
  const { results } = await db.prepare("SELECT summary FROM courses WHERE id=? AND entry IS NOT NULL")
    .bind(course).all();
  return results.length ? JSON.parse(results[0].summary) : null;
}

async function decision(env, token, file, valid) {
  const { results } = await env.DB.prepare("SELECT record FROM reviews WHERE file_id=? AND checksum=?")
    .bind(file.id, file.md5Checksum).all();
  if (results.length) return JSON.parse(results[0].record);
  const response = await drive(token, filesUrl + "/" + file.id + "?alt=media");
  const result = await review(env.AI, file, await response.blob(), valid);
  await env.DB.prepare("INSERT OR REPLACE INTO reviews(file_id,checksum,record) VALUES (?,?,?)")
    .bind(file.id, file.md5Checksum, JSON.stringify(result)).all();
  return result;
}

export async function processFile(env, id, publish, valid) {
  const token = await driveToken(env);
  const file = await fileMetadata(token, id);
  const inReview = file.parents?.includes(env.REVIEW_FOLDER);
  if (file.trashed || !file.md5Checksum || (!inReview && !file.parents?.includes(env.APPROVED_FOLDER))) return;
  const result = await decision(env, token, file, valid);
  if (!result?.record) return;
  const { course, record } = result;
  const current = await currentCourse(env.DB, course);
  if (current?.driveId === id && current.checksum === file.md5Checksum) return;
  if (!newer(record, current) || current?.checksum === record.checksum) return;
  if (inReview) {
    const latest = await fileMetadata(token, id);
    if (latest.trashed || !latest.parents?.includes(env.REVIEW_FOLDER) || latest.md5Checksum !== file.md5Checksum) return;
    const params = new URLSearchParams({ addParents: env.APPROVED_FOLDER, removeParents: env.REVIEW_FOLDER });
    const title = record.title.trim().replace(/\s+/g, " ").replace(/[\\/]/g, "-");
    await drive(token, filesUrl + "/" + id + "?" + params, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: course + " - " + title + "." + extension(file.mimeType) })
    });
  }
  const approved = await fileMetadata(token, id);
  if (approved.trashed || !approved.parents?.includes(env.APPROVED_FOLDER) || approved.md5Checksum !== file.md5Checksum) {
    throw new Error("Drive file changed during review");
  }
  if (!(await publish(env.DB, course, record)).ok) throw new Error("Publication failed");
}

export async function reconcile(env, publish) {
  const { REVIEW_FOLDER, APPROVED_FOLDER } = env;
  if (![REVIEW_FOLDER, APPROVED_FOLDER].every(folder => /^[\w-]+$/.test(folder || "")) ||
      REVIEW_FOLDER === APPROVED_FOLDER) throw new Error("Invalid Drive folders");
  const token = await driveToken(env);
  const approved = await listFiles(token, APPROVED_FOLDER);
  const pending = await listFiles(token, REVIEW_FOLDER);
  const [catalog, reviews] = await env.DB.batch([
    env.DB.prepare("SELECT id,summary FROM courses WHERE entry IS NOT NULL"),
    env.DB.prepare("SELECT file_id,checksum,json_extract(record, '$.course') AS course FROM reviews")
  ]);
  const active = new Map(approved.map(file => [file.id, file.md5Checksum]));
  const reviewed = new Map(reviews.results.map(row => [row.file_id, row]));
  const published = new Set();
  const courses = new Set();
  const removed = [];
  for (const row of catalog.results) {
    const record = JSON.parse(row.summary);
    if (semester(record.revision) && active.get(record.driveId) === record.checksum) {
      published.add(record.driveId);
      courses.add(row.id);
    } else if (record.checksum) {
      if (!(await publish(env.DB, row.id, null)).ok) throw new Error("Could not remove outdated record");
      removed.push(row.id);
    }
  }
  const jobs = [];
  for (const file of [...approved, ...pending]) {
    const saved = reviewed.get(file.id);
    if (published.has(file.id)) continue;
    if (saved?.checksum === file.md5Checksum && (!saved.course || courses.has(saved.course))) continue;
    jobs.push({ body: { id: file.id } });
  }
  for (let i = 0; i < jobs.length; i += 100) {
    await env.REVIEWS.sendBatch(jobs.slice(i, i + 100));
  }
  return { queued: jobs.length, removed };
}
