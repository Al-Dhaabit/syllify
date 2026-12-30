import React, { useEffect, useMemo, useRef, useState } from "react";
import Upload from "./Upload";
import MiniSearch from "minisearch";
import { detail, sync } from "./catalog";
import "./library.css";

function Summary({ course }) {
  const [data, setData] = useState();
  useEffect(() => {
    detail(course).then(setData, () => setData(null));
  }, [course]);

  return <>
    <h2>{course.id} · {course.title}</h2>
    <p>{course.credits != null && course.credits + " credits · "}{course.revision}</p>
    {data && <a className="full-syllabus" target="_blank" rel="noopener noreferrer"
      href={"https://drive.google.com/file/d/" + data.driveId + "/view"}>
      Read Full Syllabus ↗
    </a>}
    <p>{course.description}</p>
    <p>{course.topics.join(" · ")}</p>
    <p className="syllabus-text" role="status">
      {data ? data.summary : data === null ? "Summary unavailable. Reopen the library when connected." : "Loading summary…"}
    </p>
    {data?.assessments && <>
      <h3>Assessments</h3>
      <p className="syllabus-text">{data.assessments}</p>
    </>}
  </>;
}

export default function Library({ close }) {
  const dialog = useRef(null);
  const [entries, setEntries] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [offline, setOffline] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, select] = useState(null);
  const [limit, setLimit] = useState(30);

  useEffect(() => {
    dialog.current.showModal();
    navigator.serviceWorker?.ready.then(registration => {
      const assets = performance.getEntriesByType("resource").map(resource => resource.name);
      registration.active.postMessage({ type: "cache-library-shell", assets });
    });
    sync(setEntries).catch(() => setOffline(true));
  }, []);

  const search = useMemo(() => {
    const engine = new MiniSearch({
      fields: ["id", "title", "topics", "description"],
      extractField: (item, field) => field === "topics" ? item.topics.join(" ") : item[field],
      searchOptions: { prefix: true, boost: { id: 5, title: 3 }, combineWith: "AND" }
    });
    engine.addAll(entries || []);
    return engine;
  }, [entries]);

  const matches = useMemo(() => {
    if (!query.trim()) return entries || [];
    const byId = new Map((entries || []).map(item => [item.id, item]));
    return search.search(query).map(result => byId.get(result.id));
  }, [entries, query, search]);
  const course = entries?.find(item => item.id === selected);

  return <dialog className="syllabus-library" ref={dialog} onCancel={close} aria-label="Syllabus library">
    <header>
      {uploading ? <button onClick={() => setUploading(false)}>← Library</button> :
        course ? <button onClick={() => select(null)}>← Results</button> : <h2>Syllabus library</h2>}
      {!uploading && !course && <button onClick={() => setUploading(true)}>Upload syllabi</button>}
      <button onClick={close}>Close</button>
    </header>
    {offline && <p role="status">{entries ? "Showing saved catalog" : "Connect to download the catalog."}</p>}
    {uploading ? <Upload /> : course ? <Summary key={course.version} course={course} /> : <>
      <input type="search" autoFocus placeholder="Search courses and topics" aria-label="Search courses and topics"
        value={query} onChange={event => { setQuery(event.target.value); setLimit(30); }} />
      <p role="status">{entries ? matches.length + " courses" : offline ? "" : "Loading catalog…"}</p>
      {matches.slice(0, limit).map(item =>
        <button className="syllabus-result" key={item.id} onClick={() => select(item.id)}>
          <strong>{item.id} · {item.title}</strong>
          <span>{item.credits != null && item.credits + " credits · "}{item.revision}</span>
        </button>
      )}
      {matches.length > limit && <button onClick={() => setLimit(limit + 30)}>Show more</button>}
    </>}
  </dialog>;
}
