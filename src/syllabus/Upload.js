import React, { useState } from "react";

const uploadUrl = window.location.hostname === "syllify.vercel.app"
  ? "https://syllify-library.parts-trial.workers.dev/api/syllabi/submissions"
  : "/api/syllabi/submissions";

async function upload(file) {
  if (file.size > 10 * 1024 * 1024) return { error: "Over 10 MB" };
  try {
    const response = await fetch(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": /\.docx$/i.test(file.name)
        ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : "application/pdf" },
      body: file
    });
    if (response.status === 429) return { limited: true, error: "Wait one minute, then retry." };
    const result = await response.json();
    if (response.status === 201 && result.id) return { receipt: result.id };
    return { error: result.error || "Upload failed" };
  } catch {
    return { error: "Upload unconfirmed" };
  }
}

export default function Upload() {
  const [items, setItems] = useState([]);
  const [pending, setPending] = useState(false);

  function choose(event) {
    setItems(Array.from(event.target.files, file => ({ file })));
  }

  async function submit(event) {
    event.preventDefault();
    const queue = items.filter(item => !item.receipt);
    setPending(true);
    function update(file, state) {
      setItems(previous => previous.map(item => item.file === file ? { file, ...state } : item));
    }
    async function transfer() {
      while (queue.length) {
        const { file } = queue.shift();
        update(file, { uploading: true });
        const result = await upload(file);
        update(file, result);
        if (result.limited) {
          for (const waiting of queue.splice(0)) update(waiting.file, { error: "Waiting for retry" });
        }
      }
    }
    await Promise.all([transfer(), transfer()]);
    setPending(false);
  }

  const sent = items.filter(item => item.receipt).length;
  return <form className="syllabus-upload" onSubmit={submit}>
    <h2>Upload syllabi</h2>
    <p>Select one or more PDF or DOCX files, up to 10 MB each. Syllify reads the course code and name from each syllabus and renames approved files automatically.</p>
    <label>Syllabus files
      <input name="pdf" type="file" multiple accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required disabled={pending} onChange={choose} />
    </label>
    <button className="full-syllabus" disabled={pending || sent === items.length}>
      {pending ? "Uploading…" : items.some(item => item.error) ? "Retry failed uploads" : "Submit files"}
    </button>
    <p role="status">{items.length > 0 && sent + " of " + items.length + " submitted for review"}</p>
    <ul>
      {items.map(({ file, uploading, receipt, error }, index) =>
        <li key={index}>
          <strong>{file.name}</strong>
          <span>{receipt ? "Submitted · Receipt " + receipt : error || (uploading ? "Uploading…" : "Waiting")}</span>
        </li>
      )}
    </ul>
  </form>;
}
