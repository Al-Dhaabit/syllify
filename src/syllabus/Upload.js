import React, { useState } from "react";

export default function Upload() {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const course = form.elements.course.value.trim().toUpperCase();
    const file = form.elements.pdf.files[0];
    if (file.size > 10 * 1024 * 1024) {
      setMessage("Choose a PDF up to 10 MB.");
      return;
    }
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/syllabi/submissions?course=" + encodeURIComponent(course), {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        body: file
      });
      const result = await response.json();
      if (response.status === 201 && result.id) {
        form.reset();
        setMessage("Uploaded to Google Drive for review · " + result.course + " · Receipt " + result.id);
      } else {
        setMessage(result.error || "Upload failed. Try again.");
      }
    } catch {
      setMessage("Could not confirm the upload. Check your connection.");
    } finally {
      setPending(false);
    }
  }

  return <form className="syllabus-upload" onSubmit={submit}>
    <h2>Upload syllabus</h2>
    <p>Two agents check your PDF in Google Drive. Approved syllabi appear in search automatically.</p>
    <label>Course code
      <input name="course" required maxLength={64} placeholder="ENGL211" autoCapitalize="characters" />
    </label>
    <label>Syllabus PDF (up to 10 MB)
      <input name="pdf" type="file" accept=".pdf,application/pdf" required />
    </label>
    <button className="full-syllabus" disabled={pending}>{pending ? "Uploading…" : "Submit PDF"}</button>
    <p role="status">{message}</p>
  </form>;
}
