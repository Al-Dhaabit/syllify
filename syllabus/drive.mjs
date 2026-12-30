import { review } from "./review.mjs";

const filesUrl = "https://www.googleapis.com/drive/v3/files";
const fields = "id,name,createdTime,md5Checksum";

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

export async function uploadPdf(token, folder, course, file) {
  const boundary = crypto.randomUUID();
  const metadata = { name: course + ".pdf", parents: [folder], mimeType: "application/pdf" };
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,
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
      q: `'${folder}' in parents and trashed = false and mimeType = 'application/pdf'`,
      fields: `nextPageToken,incompleteSearch,files(${fields})`,
      pageSize: "100"
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await (await drive(token, filesUrl + "?" + params)).json();
    if (page.incompleteSearch || !Array.isArray(page.files)) throw new Error("Incomplete Drive listing");
    for (const file of page.files) {
      const course = file.name.match(/^([A-Z0-9][A-Z0-9_-]{0,63})\.pdf$/i)?.[1].toUpperCase();
      if (course && file.md5Checksum) files.push({ ...file, course });
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return files.sort((a, b) => b.createdTime.localeCompare(a.createdTime));
}

async function checkFile(token, file, folder) {
  const current = await (await drive(token, filesUrl + "/" + file.id + "?fields=parents,trashed,md5Checksum")).json();
  if (current.trashed || !current.parents?.includes(folder) || current.md5Checksum !== file.md5Checksum) {
    throw new Error("Drive file changed during review");
  }
}

async function moveApproved(token, file, env) {
  const params = new URLSearchParams({ addParents: env.APPROVED_FOLDER, removeParents: env.REVIEW_FOLDER });
  await drive(token, filesUrl + "/" + file.id + "?" + params, { method: "PATCH" });
}

async function decision(env, token, file, previous, valid) {
  const { results } = await env.DB.prepare("SELECT record FROM reviews WHERE file_id=? AND checksum=?")
    .bind(file.id, file.md5Checksum).all();
  if (results.length) {
    const saved = JSON.parse(results[0].record);
    if (saved.course === file.course && saved.previousRevision === (previous?.revision ?? null)) {
      return saved.record;
    }
  }
  const response = await drive(token, filesUrl + "/" + file.id + "?alt=media");
  const record = await review(env.AI, file, await response.blob(), file.course, previous, valid);
  const saved = { course: file.course, previousRevision: previous?.revision ?? null, record };
  await env.DB.prepare("INSERT OR REPLACE INTO reviews(file_id,checksum,record) VALUES (?,?,?)")
    .bind(file.id, file.md5Checksum, JSON.stringify(saved)).all();
  return record;
}

export async function reconcile(env, publish, valid) {
  const { REVIEW_FOLDER, APPROVED_FOLDER } = env;
  if (![REVIEW_FOLDER, APPROVED_FOLDER].every(folder => /^[\w-]+$/.test(folder || "")) ||
      REVIEW_FOLDER === APPROVED_FOLDER) throw new Error("Invalid Drive folders");
  const token = await driveToken(env);
  const approved = await listFiles(token, APPROVED_FOLDER);
  const pending = await listFiles(token, REVIEW_FOLDER);
  const { results } = await env.DB.prepare("SELECT id,summary FROM courses WHERE entry IS NOT NULL").all();
  const existing = new Map(results.map(row => [row.id, JSON.parse(row.summary)]));
  const report = { published: [], removed: [], rejected: [], failed: [] };
  for (const [course, record] of existing) {
    if (record.checksum && !approved.some(file => file.id === record.driveId && file.course === course &&
        file.md5Checksum === record.checksum)) {
      if (!(await publish(env.DB, course, null)).ok) throw new Error("Could not remove outdated record");
      report.removed.push(course);
      existing.delete(course);
    }
  }

  const active = new Map(approved.map(file => [file.id, file]));
  const candidates = [...approved, ...pending];
  for (const file of candidates) {
    const { course } = file;
    const previous = existing.get(course);
    if (previous?.driveId === file.id) continue;
    const inReview = !active.has(file.id);
    if (!inReview && previous) continue;
    if (previous && active.get(previous.driveId)?.md5Checksum === file.md5Checksum) continue;
    try {
      const record = await decision(env, token, file, previous, valid);
      if (!record) {
        report.rejected.push(file.id);
        continue;
      }
      if (inReview) {
        await checkFile(token, file, REVIEW_FOLDER);
        await moveApproved(token, file, env);
      }
      await checkFile(token, file, APPROVED_FOLDER);
      if (!(await publish(env.DB, course, record)).ok) throw new Error("Publication failed");
      active.set(file.id, file);
      existing.set(course, record);
      report.published.push(course);
    } catch {
      report.failed.push(course);
    }
  }
  return report;
}
