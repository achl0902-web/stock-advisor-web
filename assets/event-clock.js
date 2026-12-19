import { isDay } from "./calendar-day.js";
import { esc } from "./md.js";

const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const SOURCE_INSTANT = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const IANA = /^[A-Za-z][A-Za-z_+\-0-9]*(?:\/[A-Za-z_+\-0-9]+)+$/;
export const eventKstClock = x => typeof x?.time === "string" && CLOCK.test(x.time) ? x.time : null;

function sourceUrl(x) {
  for (const field of [x.source_url, x.url, x.source]) {
    if (typeof field !== "string") continue;
    try {
      const url = new URL(field);
      if (url.protocol === "https:" && !url.username && !url.password && !url.port) return url;
    } catch {}
  }
  return null;
}

// Only the schedule endpoints covered by the BLS calendar’s published Eastern
// Time convention count. Neither an event name nor a country/date_zone implies
// a clock or source provenance. https://www.bls.gov/schedule/2026/12_sched_list.htm
function blsSchedule(url) {
  return url.hostname === "www.bls.gov" &&
    /^\/schedule\/(?:\d{4}\/(?:\d{2}_sched(?:_list)?\.htm)?|news_release\/(?:bls\.ics|[a-z_]+\.htm))$/i.test(url.pathname);
}
function localClock(at, zone) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "shortOffset",
    }).formatToParts(at);
  } catch { return null; }
  const {year, month, day, hour, minute, timeZoneName} = Object.fromEntries(parts.map(({type, value}) => [type, value]));
  return year && month && day && hour && minute && timeZoneName
    ? `${year}-${month}-${day} ${hour}:${minute} ${timeZoneName}` : null;
}

export function eventLocalClock(x) {
  if (!x || x.stale || x.source === "yfinance" || !["scheduled", "confirmed"].includes(x.status)) return null;
  const kst = eventKstClock(x);
  if (!kst || !isDay(x.date) || x.end_date && x.end_date !== x.date) return null;
  const url = sourceUrl(x);
  if (!url) return null;
  const at = new Date(`${x.date}T${kst}:00+09:00`);
  const expected = blsSchedule(url) ? "America/New_York" : null;
  let zone = expected;
  if (x.source_timezone != null || x.source_at != null) {
    const absolute = typeof x.source_at === "string" && SOURCE_INSTANT.exec(x.source_at);
    if (!absolute || !isDay(absolute[1]) || typeof x.source_timezone !== "string" || !IANA.test(x.source_timezone) ||
        (expected && expected !== x.source_timezone) ||
        Math.floor(Date.parse(x.source_at) / 60_000) * 60_000 !== +at) return null;
    zone = x.source_timezone;
  }
  if (!zone || zone === "Asia/Seoul") return null;
  const label = localClock(at, zone);
  return label ? { label, zone, url: url.href } : null;
}

export function eventClockDetails(x, { sourceLink = false } = {}) {
  const local = eventLocalClock(x);
  return local ? `<details class="event-clock"><summary><small>${esc(x.date)} ${esc(x.time)} KST</small><small class="event-clock-toggle">현지시간</small></summary>
    <div class="event-clock-local"><small>${esc(local.label)} · ${esc(local.zone)}${sourceLink ? ` · <a href="${esc(local.url)}" target="_blank" rel="noopener noreferrer">원문</a>` : ""}</small></div></details>` : "";
}
