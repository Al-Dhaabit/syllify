import React, { useState, useEffect, useRef, useCallback } from "react";
import "./App.css";
import { FaEnvelope, FaLinkedin, FaSearch } from "react-icons/fa";
import Papa from "papaparse";
import ScheduleInterface from "./components/ScheduleInterface";

const SHEET_ID_25_26 = "1UUjSCTgCK7yZLvlrwwoZ2341K9aCwiYMiR7Qs8fegRA";
const SHEET_ID_26_27 = "1bI-jXiF48S7j6YuvvNYRcpzh9e2MlZE-cICxu3ONZGg";
const SHEET_GID_FALL = "672481223";
const SHEET_GID_SPRING = "1605186669";

// NEW: origins to preconnect/dns-prefetch (keep ≤ 4)
const PRECONNECT_ORIGINS = [
  "https://docs.google.com",
  "https://doc-0g-10-sheets.googleusercontent.com",
  "https://www.gstatic.com",
];

// Accept docId and gid as argument
async function fetchGoogleSheet(docId, gid) {
  const url = `https://docs.google.com/spreadsheets/d/${docId}/export?format=csv&gid=${gid}`;
  // console.log("🔗 Fetching URL:", url);

  try {
    const res = await fetch(url);
    const text = await res.text();

    const parsed = Papa.parse(text, {
      header: false,
      skipEmptyLines: true,
    });

    const rows = parsed.data;
    if (!rows || rows.length === 0) {
      console.error("❌ No rows found in sheet");
      return [];
    }

    // Find header row
    let headerRowIndex = -1;
    let headerRow = null;
    for (let i = 0; i < Math.min(10, rows.length); i++) {
      const row = rows[i];
      if (
        row &&
        row.some((cell) => {
          const cellStr = (cell || "").toString().toLowerCase();
          return (
            cellStr.includes("subject") ||
            cellStr.includes("subj") ||
            cellStr.includes("course") ||
            cellStr.includes("code") || // Added 'code'
            cellStr.includes("id") ||   // Added 'id'
            cellStr.includes("dept") ||
            cellStr.includes("cat") ||
            cellStr.includes("number") ||
            cellStr.includes("sect") ||
            cellStr.includes("instructors") ||
            cellStr.includes("credit") ||
            cellStr.includes("crdt")
          );
        })
      ) {
        headerRowIndex = i;
        headerRow = row;
        break;
      }
    }

    if (!headerRow) {
      console.error("❌ Could not find header row in sheet");
      // console.log("First 5 rows:", rows.slice(0, 5));
      return [];
    }

    // Normalize headers
    const headers = headerRow.map((h) =>
      (h || "")
        .toString()
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "")
        .replace(/[^a-z0-9]/g, "")
    );

    // console.log("📌 Normalized headers:", headers);

    // Data rows
    const dataRows = rows.slice(headerRowIndex + 1);

    // Convert rows into objects
    const objects = dataRows.map((row) => {
      const obj = {};
      headers.forEach((h, i) => {
        // Only keep the FIRST occurrence of each header (e.g. columns M/N "Time Start"/"Time End"
        // take priority over duplicate Ramadan timing columns Q/R)
        if (!(h in obj)) {
          obj[h] = row[i] != null ? String(row[i]).trim() : "";
        }
      });
      return obj;
    });

    // console.log(`✅ Found ${objects.length} rows`);
    // console.log(`✅ Found ${objects.length} rows`);
    if (objects.length > 0) {
      // console.log("✅ Sample row:", objects[0]);
    }

    return objects;
  } catch (error) {
    console.error("❌ Error fetching sheet:", error);
    return [];
  }
}

const Library = React.lazy(() => import("./syllabus/Library"));

function App() {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [showDisclaimer, setShowDisclaimer] = useState(false);
  const [showRefreshReminder, setShowRefreshReminder] = useState(false);

  // NEW: Timer for refresh reminder (every 30 minutes)
  useEffect(() => {
    // Show reminder after 30 minutes (1800000 ms)
    const timer = setTimeout(() => {
      setShowRefreshReminder(true);
    }, 1800000);

    return () => clearTimeout(timer);
  }, []);
  // Lock background scroll for ANY modal popup
  useEffect(() => {
    document.body.style.overflow = showDisclaimer || libraryOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [showDisclaimer, libraryOpen]);

  // Semester data for the planner
  const [sheetDataFall25, setSheetDataFall25] = useState([]);
  const [sheetDataSpring26, setSheetDataSpring26] = useState([]);
  const [sheetDataFall26, setSheetDataFall26] = useState([]);
  const [sheetDataSpring27, setSheetDataSpring27] = useState([]);
  const loadingRef = useRef({ fall25: false, spring26: false, fall26: false, spring27: false });

  // Preconnect to the sheet hosts.
  useEffect(() => {
    try {
      const head = document.head;
      PRECONNECT_ORIGINS.forEach((origin) => {
        const pre = document.createElement("link");
        pre.rel = "preconnect";
        pre.href = origin;
        pre.crossOrigin = "anonymous";
        head.appendChild(pre);

        const dns = document.createElement("link");
        dns.rel = "dns-prefetch";
        dns.href = origin;
        head.appendChild(dns);
      });
    } catch { }
  }, []);

  // NEW: Register a lightweight service worker for caching
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => { });
    }
  }, []);

  // NEW: Lazy loader for a semester's sheet (memoized)
  const loadSheet = useCallback(async (semester) => {
    if (loadingRef.current[semester]) return;
    if (semester === "fall25" && sheetDataFall25.length > 0) return;
    if (semester === "spring26" && sheetDataSpring26.length > 0) return;
    if (semester === "fall26" && sheetDataFall26.length > 0) return;
    if (semester === "spring27" && sheetDataSpring27.length > 0) return;

    loadingRef.current[semester] = true;
    try {
      let docId, gid;
      if (semester === "fall25") { docId = SHEET_ID_25_26; gid = SHEET_GID_FALL; }
      else if (semester === "spring26") { docId = SHEET_ID_25_26; gid = SHEET_GID_SPRING; }
      else if (semester === "fall26") { docId = SHEET_ID_26_27; gid = SHEET_GID_FALL; }
      else if (semester === "spring27") { docId = SHEET_ID_26_27; gid = SHEET_GID_SPRING; }

      const data = await fetchGoogleSheet(docId, gid);
      if (semester === "fall25") setSheetDataFall25(data || []);
      else if (semester === "spring26") setSheetDataSpring26(data || []);
      else if (semester === "fall26") setSheetDataFall26(data || []);
      else if (semester === "spring27") setSheetDataSpring27(data || []);
    } finally {
      loadingRef.current[semester] = false;
    }
  }, [sheetDataFall25.length, sheetDataSpring26.length, sheetDataFall26.length, sheetDataSpring27.length]);

  useEffect(() => {
    loadSheet("fall25");
    loadSheet("spring26");
    loadSheet("fall26");
    loadSheet("spring27");
  }, [loadSheet]);

  // NEW: Opportunistically prefetch Fall 25 sheet when the browser is idle
  useEffect(() => {
    const idleId =
      "requestIdleCallback" in window
        ? window.requestIdleCallback(() => loadSheet("fall25"))
        : setTimeout(() => loadSheet("fall25"), 1500);
    return () => {
      if ("cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleId);
      } else {
        clearTimeout(idleId);
      }
    };
  }, [loadSheet]);

  useEffect(() => {
    const handleUnload = () => {
      // Clear active search state
      localStorage.removeItem('coursalog_search_state');
      // Clear active schedule state
      localStorage.removeItem('coursalog_state');
      localStorage.removeItem('coursalog_schedule_results');
      // Clear active mode (optional, but requested "reset everything")
      localStorage.removeItem('coursalog_mode');
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => window.removeEventListener('beforeunload', handleUnload);
  }, []);

  useEffect(() => {
    if (!localStorage.getItem("coursalogDisclaimerAgreed")) {
      setShowDisclaimer(true);
    }
  }, []);

  const handleAgree = () => {
    setShowDisclaimer(false);
    localStorage.setItem("coursalogDisclaimerAgreed", "yes");
  };

  return (
    <div className="app">
      {/* --- NEW: Refresh Reminder Popup --- */}
      {showRefreshReminder && (
        <div className="coursalog-popup-overlay">
          <div className="coursalog-popup" style={{ maxWidth: 420 }}>
            <h2>Refresh for Latest Info</h2>
            <div style={{ marginBottom: "1.5em", textAlign: "center" }}>
              <span>
                Course and sheet data change WAY TOO often.
              </span>
            </div>
            <button
              className="search-btn"
              style={{ marginBottom: "0em" }}
              onClick={() => window.location.reload()}
            >
              Refresh
            </button>
          </div>
        </div>
      )}

      {/* Disclaimer Popup */}
      {showDisclaimer && (
        <div className="coursalog-popup-overlay">
          <div className="coursalog-popup">
            <h2>By using Syllify you agree that:</h2>
            <ul>
              <li>
                <b>Syllify is for convenience only.</b> You should not solely
                depend on it for official course planning.
              </li>
              <li>
                <b>Always use official university sources</b> like SIS, official
                Google Sheets, and academic advisors for the most accurate and
                up-to-date course information.
              </li>
              <li>
                <b>Data on Syllify may be inaccurate or outdated.</b>{" "}
                Double-check all information before making decisions.
              </li>
              <li>
                <b>Syllify is not an official RIT resource</b> and is not
                managed by RIT or any RIT staff. It is developed and maintained
                by a single student at RIT Dubai.
              </li>
            </ul>
            <button className="search-btn" onClick={handleAgree}>
              I agree
            </button>
          </div>
        </div>
      )}

      <div className="starfield"></div>
      <main>
        <div className="center-vertical">
          <h1 className="title">Syllify</h1>

          <div className="mode-toggle">
            <button onClick={() => setLibraryOpen(true)}><FaSearch /> Syllabus library</button>
          </div>
          {libraryOpen && <React.Suspense fallback={<p role="status">Loading library…</p>}>
            <Library close={() => setLibraryOpen(false)} />
          </React.Suspense>}

          <ScheduleInterface
            sheetDataFall25={sheetDataFall25}
            sheetDataSpring26={sheetDataSpring26}
            sheetDataFall26={sheetDataFall26}
            sheetDataSpring27={sheetDataSpring27}
          />
        </div>
      </main>

      <footer className="footer">
        <span className="footer-text">
          Developed by Khaled Miari for RIT Dubai |{" "}
          <a
            href="https://docs.google.com/document/d/1b_Jvh-drFciVR0QkT0-NWbAfpPMUBGiRQtkv3mb1G4A/edit?usp=sharing"
            className="footer-link"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Terms and Conditions"
            title="Terms and Conditions"
          >
            Terms and Conditions
          </a>{" "}
          | Contact me&nbsp;@
          <a
            href="mailto:km2495@rit.edu"
            className="footer-icon"
            aria-label="Email"
            title="Email"
          >
            <FaEnvelope />
          </a>
          <a
            href="https://linkedin.com/in/khaledmiari"
            className="footer-icon"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="LinkedIn"
            title="LinkedIn"
          >
            <FaLinkedin />
          </a>
        </span>
      </footer>

    </div>
  );
}

export default App;
