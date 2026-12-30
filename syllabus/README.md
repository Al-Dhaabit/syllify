# Syllabus library

Run `npm run build` from the repository root, then enter this directory.
For a local library, run

```sh
npx wrangler d1 execute syllify-library --local --file schema.sql
npx wrangler dev --var PUBLISH_TOKEN:local-only
```

The Worker serves the site and API. For deployment, create a queue with `npx wrangler queues create syllify-reviews --message-retention-period-secs 86400` and create a D1 database with `npx wrangler d1 create syllify-library`, set its ID in `wrangler.toml`, apply the schema with `--remote` instead of `--local` and run `npx wrangler deploy`.

## Drive authorization

Enable the Google Drive API and authorize an OAuth client for the account that owns the two folders in `wrangler.toml`. Obtain a refresh token using offline access and the Drive scope that permits reading and writing those existing folders. The chat connector is separate. Store GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN and PUBLISH_TOKEN using `npx wrangler secret put NAME` or locally in the ignored `syllabus/.dev.vars`. Never place these in React variables. Keep Review private and grant the intended students read access to Approved in Drive. Configure upload rate limits before public use.

## Review and indexing

The website uploads up to two PDFs at a time, each up to 10 MiB, directly to Review with temporary names. The Worker queues each Drive file ID for immediate review by one consumer. Every five minutes the Worker checks both folders for missed uploads and changes. Workers AI converts the PDF to text. The first agent extracts the course, credits, revision, summary and assessments. A second agent checks those details against the source, including whether a replacement is newer. This is an automated content check and cannot establish institutional authenticity.

The Worker renames accepted PDFs to Course Code - Course Name.pdf, moves them to Approved and checks folder membership and checksum before publishing. Rejections stay private in Review. D1 caches decisions by file and checksum. Transient failures retry through the queue. Students open the original approved PDF in Drive. Removing a PDF from Approved removes its indexed record.

For immediate synchronization send a bearer-authenticated POST to `/api/syllabi/sync`. The response reports the number of queued files and removed course codes. Reapply schema.sql to existing databases to add the reviews table.

The archived `legacy-courses.json` contains 136 records. Review the duplicate MATH161 and ISTE230 entries and supply verified credits, revisions and PDF IDs before publishing. The archive is outside the web assets.

## Local benchmark

Chrome with a 390 × 844 viewport, 4× CPU slowdown, 150 ms latency and 1.6 Mbps download. A synthetic 1,000-course catalog compressed to 54,701 bytes. Opening the library through first results took 1.33 seconds. Seven inputs took 19–35 ms through two animation frames. A cached summary opened after an offline reload. Results depend on catalog content and device.
