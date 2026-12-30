const seasons = ["Winter", "Spring", "Summer", "Fall"];
const term = /\b(fall|spring|summer|winter)\s*[-–]?\s*(20\d{2}|\d{2})(?:\s*[-–/]\s*(20\d{2}|\d{2}))?\b/i;
const reversed = /\b(20\d{2})\s*[-–/]\s*(20\d{2}|\d{2})\s+(fall|spring|summer|winter)\b/i;
const year = number => Number(number) + (number.length === 2 ? 2000 : 0);

export function semester(source) {
  const header = source.split(/course approval date|last revision date|office hours/i)[0].slice(0, 1800);
  const match = header.match(term);
  const reverse = header.match(reversed);
  if (!match && !reverse) return null;
  const [season, start, end] = match ? match.slice(1) : [reverse[3], reverse[1], reverse[2]];
  const index = seasons.findIndex(value => value.toLowerCase() === season.toLowerCase());
  const calendarYear = year(end && index !== 3 ? end : start);
  if (end && year(end) !== year(start) + 1) return null;
  return { label: seasons[index] + " " + calendarYear, order: calendarYear * 4 + index };
}

export function revisionDate(source) {
  const label = source.match(/(?:last revision date|syllabus date|revised on|last updated)\s*:?\s*([\s\S]{1,60})/i)?.[1]?.split(/course number|course title|undergraduate/i)[0];
  if (!label) return 0;
  const iso = label.match(/\b20\d{2}-\d{2}-\d{2}\b/);
  if (iso) return Date.parse(iso[0]) || 0;
  const date = label.match(/\b(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(?:\d{1,2},?\s+)?(?:20\d{2}|\d{2})\b/i);
  if (!date) return 0;
  const normalized = date[0].replace(/(\d)(?:st|nd|rd|th)/i, "$1")
    .replace(/\b(\d{2})$/, "20$1");
  return Date.parse(normalized + " UTC") || 0;
}

export function newer(record, current) {
  const next = semester(record.revision)?.order;
  const prior = semester(current.revision)?.order;
  if (!next || !prior) {
    const date = entry => entry.revisedAt || Date.parse(entry.revision);
    return date(record) > date(current);
  }
  return next > prior || (next === prior && record.revisedAt > (current.revisedAt || 0));
}
