import { upload } from "./submissions.mjs";
import { reconcile, processFile } from "./drive.mjs";

const json = (data, status = 200) => Response.json(data, { status });

async function compress(data) {
  const stream = new Response(JSON.stringify(data)).body.pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

function valid({ title, credits, description, topics, revision, summary, assessments, driveId }) {
  const short = value => typeof value === "string" && value.trim() && value.length <= 200;
  return short(title) && (credits === null || (Number.isFinite(credits) && credits >= 0)) &&
    typeof description === "string" && description.length <= 500 &&
    Array.isArray(topics) && topics.length <= 30 && topics.every(short) &&
    short(revision) && typeof summary === "string" && summary.trim() &&
    typeof assessments === "string" && assessments.length <= 20000 && summary.length <= 100000 && /^[\w-]{10,200}$/.test(driveId);
}

async function publish(db, id, data) {
  // Rebuild once per edit. Guard both writes against concurrent publishers.
  for (let attempt = 0; attempt < 4; attempt++) {
    const [state, rows] = await db.batch([
      db.prepare("SELECT version FROM catalog"),
      db.prepare("SELECT entry FROM courses WHERE entry IS NOT NULL AND id != ?").bind(id)
    ]);
    const previous = state.results[0].version;
    const version = previous + 1;
    const entries = rows.results.map(row => JSON.parse(row.entry));
    let entry = null;
    if (data) {
      const { title, credits, description, topics, revision } = data;
      entry = { id, title, credits, description, topics, revision, version };
      entries.push(entry);
    }
    const snapshot = await compress(entries);
    if (snapshot.byteLength > 1900000) return json({ error: "Index exceeds D1 row limit" }, 413);
    const [write] = await db.batch([
      db.prepare(`INSERT INTO courses(id,version,entry,summary)
        SELECT ?,?,?,? FROM catalog WHERE version = ?
        ON CONFLICT(id) DO UPDATE SET version=excluded.version, entry=excluded.entry, summary=excluded.summary`)
        .bind(id, version, entry && JSON.stringify(entry), data && JSON.stringify(data), previous),
      db.prepare("UPDATE catalog SET version=?,snapshot=? WHERE version=?").bind(version, snapshot, previous)
    ]);
    if (write.meta.changes) return json({ version });
  }
  return json({ error: "Concurrent update, retry" }, 409);
}

export default {
  async queue(batch, env) {
    for (const message of batch.messages) {
      await processFile(env, message.body.id, publish, valid);
    }
  },
  async scheduled(event, env) {
    await reconcile(env, publish);
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname, searchParams } = url;
    if (pathname === "/api/syllabi/submissions") {
      const origin = request.headers.get("Origin");
      const headers = {
        "Access-Control-Allow-Origin": "https://syllify.vercel.app",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Vary": "Origin"
      };
      if (origin && origin !== headers["Access-Control-Allow-Origin"] && origin !== url.origin) {
        return json({}, 403);
      }
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
      if (request.method !== "POST") return json({}, 405);
      const key = request.headers.get("CF-Connecting-IP") || "local";
      const { success } = await env.UPLOAD_LIMIT.limit({ key });
      const response = success ? await upload(request, env) :
        json({ error: "Upload limit reached. Wait one minute, then retry." }, 429);
      for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      return response;
    }
    if (pathname === "/api/syllabi/sync" && request.method === "POST") {
      if (!env.PUBLISH_TOKEN || request.headers.get("Authorization") !== "Bearer " + env.PUBLISH_TOKEN) {
        return json({}, 401);
      }
      return json(await reconcile(env, publish));
    }
    const course = pathname.match(/^\/api\/syllabi\/courses\/([\w.-]{1,64})$/);
    const db = env.DB;
    if (request.method !== "GET") return json({}, 405);
    const manifest = pathname === "/api/syllabi/manifest";
    const index = pathname === "/api/syllabi/index";
    if (!course && !manifest && !index) return json({}, 404);
    const since = Number(searchParams.get("since"));
    const delta = index && Number.isSafeInteger(since) && since > 0;
    const [result, changes] = await db.batch([
      course ? db.prepare("SELECT version,summary FROM courses WHERE id=? AND entry IS NOT NULL").bind(course[1])
        : db.prepare(index && !delta ? "SELECT version,snapshot FROM catalog" : "SELECT version FROM catalog"),
      ...(delta ? [db.prepare("SELECT id,entry FROM courses WHERE version > ?").bind(since)] : [])
    ]);
    const row = result.results[0];
    if (!row) return json({}, 404);
    const { version } = row;
    const headers = {
      ETag: `"syllabi-${version}"`,
      "Cache-Control": "public, no-cache",
      "Content-Type": "application/json",
      "X-Catalog-Version": String(version)
    };
    if (request.headers.get("If-None-Match") === headers.ETag) return new Response(null, { status: 304, headers });
    if (manifest) return Response.json({ version }, { headers });
    if (course) return Response.json({ ...JSON.parse(row.summary), version }, { headers });
    headers["Content-Encoding"] = "gzip";
    const bytes = delta ? await compress(changes.results.map(({ id, entry }) => entry ? JSON.parse(entry) : { id }))
      : new Uint8Array(row.snapshot);
    return new Response(bytes, { headers, encodeBody: "manual" });
  }
};
