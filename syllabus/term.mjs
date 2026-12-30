const seasons = ["Winter", "Spring", "Summer", "Fall"];
const term = /\b(fall|spring|summer|winter)\s*[-–]?\s*(20\d{2}|\d{2})(?:\s*[-–/]\s*(20\d{2}|\d{2}))?\b/i;
const reversed = /\b(20\d{2})\s*[-–/]\s*(20\d{2}|\d{2})\s+(fall|spring|summer|winter)\b/i;
const year = number => Number(number) + (number.length === 2 ? 2000 : 0);

export function semester(source) {
  const header = source.split(/course approval date|last revision date|office hours/i)[0].slice(0, 1800);
  // Prefer the labeled offering to dates in the title or other header text.
  const labeled = header.match(/\bsemester(?:[\s–—-]*year)?\b([\s\S]{0,300})/i)?.[1];
  const offering = labeled && (term.test(labeled) || reversed.test(labeled)) ? labeled : header;
  const match = offering.match(term);
  const reverse = offering.match(reversed);
  if (!match && !reverse) return null;
  const [season, start, end] = match ? match.slice(1) : [reverse[3], reverse[1], reverse[2]];
  const index = seasons.findIndex(value => value.toLowerCase() === season.toLowerCase());
  const calendarYear = year(end && index !== 3 ? end : start);
  if (end && year(end) !== year(start) + 1) return null;
  return { label: seasons[index] + " " + calendarYear, order: calendarYear * 4 + index };
}

export function newer(record, current) {
  const next = semester(record.revision)?.order;
  const prior = current && semester(current.revision)?.order;
  return next !== undefined && (prior == null || next > prior);
}
