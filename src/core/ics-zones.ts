import { fromUTC, toUTC, type ISODate } from "./dates";

/**
 * Time zones of a calendar file (ics-read.ts): the names Outlook uses, and a wall clock in one zone as it reads in
 * another. The engine's own zone data (Intl) does the work, summer time included.
 */

/** Windows' names for zones, as Outlook and Exchange write them, by the place that stands for each. */
const WINDOWS: Record<string, string> = {
  "Dateline Standard Time": "Etc/GMT+12", "UTC-11": "Etc/GMT+11", "Aleutian Standard Time": "America/Adak", "Hawaiian Standard Time": "Pacific/Honolulu", "Marquesas Standard Time": "Pacific/Marquesas",
  "Alaskan Standard Time": "America/Anchorage", "UTC-09": "Etc/GMT+9", "Pacific Standard Time": "America/Los_Angeles", "Pacific Standard Time (Mexico)": "America/Tijuana", "UTC-08": "Etc/GMT+8",
  "Mountain Standard Time": "America/Denver", "US Mountain Standard Time": "America/Phoenix", "Mountain Standard Time (Mexico)": "America/Mazatlan", "Yukon Standard Time": "America/Whitehorse",
  "Central Standard Time": "America/Chicago", "Central America Standard Time": "America/Guatemala", "Central Standard Time (Mexico)": "America/Mexico_City", "Canada Central Standard Time": "America/Regina", "Easter Island Standard Time": "Pacific/Easter",
  "Eastern Standard Time": "America/New_York", "US Eastern Standard Time": "America/Indiana/Indianapolis", "Eastern Standard Time (Mexico)": "America/Cancun", "SA Pacific Standard Time": "America/Bogota", "Cuba Standard Time": "America/Havana", "Haiti Standard Time": "America/Port-au-Prince",
  "Atlantic Standard Time": "America/Halifax", "Paraguay Standard Time": "America/Asuncion", "Venezuela Standard Time": "America/Caracas", "Central Brazilian Standard Time": "America/Cuiaba", "SA Western Standard Time": "America/La_Paz", "Pacific SA Standard Time": "America/Santiago",
  "Newfoundland Standard Time": "America/St_Johns", "E. South America Standard Time": "America/Sao_Paulo", "SA Eastern Standard Time": "America/Cayenne", "Argentina Standard Time": "America/Argentina/Buenos_Aires", "Montevideo Standard Time": "America/Montevideo", "Bahia Standard Time": "America/Bahia", "Tocantins Standard Time": "America/Araguaina", "Greenland Standard Time": "America/Nuuk", "Magallanes Standard Time": "America/Punta_Arenas",
  "UTC-02": "Etc/GMT+2", "Azores Standard Time": "Atlantic/Azores", "Cape Verde Standard Time": "Atlantic/Cape_Verde", "UTC": "UTC", "Coordinated Universal Time": "UTC", "GMT Standard Time": "Europe/London", "Greenwich Standard Time": "Atlantic/Reykjavik", "Morocco Standard Time": "Africa/Casablanca",
  "W. Europe Standard Time": "Europe/Berlin", "Central Europe Standard Time": "Europe/Budapest", "Romance Standard Time": "Europe/Paris", "Central European Standard Time": "Europe/Warsaw", "W. Central Africa Standard Time": "Africa/Lagos", "Namibia Standard Time": "Africa/Windhoek",
  "GTB Standard Time": "Europe/Bucharest", "E. Europe Standard Time": "Europe/Chisinau", "FLE Standard Time": "Europe/Kiev", "Middle East Standard Time": "Asia/Beirut", "Egypt Standard Time": "Africa/Cairo", "Israel Standard Time": "Asia/Jerusalem", "South Africa Standard Time": "Africa/Johannesburg", "Kaliningrad Standard Time": "Europe/Kaliningrad", "Syria Standard Time": "Asia/Damascus", "Jordan Standard Time": "Asia/Amman", "Libya Standard Time": "Africa/Tripoli", "Sudan Standard Time": "Africa/Khartoum",
  "Turkey Standard Time": "Europe/Istanbul", "Arab Standard Time": "Asia/Riyadh", "Arabic Standard Time": "Asia/Baghdad", "Belarus Standard Time": "Europe/Minsk", "Russian Standard Time": "Europe/Moscow", "E. Africa Standard Time": "Africa/Nairobi", "Iran Standard Time": "Asia/Tehran",
  "Arabian Standard Time": "Asia/Dubai", "Azerbaijan Standard Time": "Asia/Baku", "Georgian Standard Time": "Asia/Tbilisi", "Caucasus Standard Time": "Asia/Yerevan", "Mauritius Standard Time": "Indian/Mauritius", "Russia Time Zone 3": "Europe/Samara", "Saratov Standard Time": "Europe/Saratov", "Astrakhan Standard Time": "Europe/Astrakhan", "Afghanistan Standard Time": "Asia/Kabul",
  "West Asia Standard Time": "Asia/Tashkent", "Pakistan Standard Time": "Asia/Karachi", "Ekaterinburg Standard Time": "Asia/Yekaterinburg", "India Standard Time": "Asia/Kolkata", "Sri Lanka Standard Time": "Asia/Colombo", "Nepal Standard Time": "Asia/Kathmandu", "Central Asia Standard Time": "Asia/Bishkek", "Bangladesh Standard Time": "Asia/Dhaka", "Omsk Standard Time": "Asia/Omsk", "Myanmar Standard Time": "Asia/Yangon",
  "SE Asia Standard Time": "Asia/Bangkok", "N. Central Asia Standard Time": "Asia/Novosibirsk", "North Asia Standard Time": "Asia/Krasnoyarsk", "China Standard Time": "Asia/Shanghai", "Singapore Standard Time": "Asia/Singapore", "Taipei Standard Time": "Asia/Taipei", "W. Australia Standard Time": "Australia/Perth", "North Asia East Standard Time": "Asia/Irkutsk", "Ulaanbaatar Standard Time": "Asia/Ulaanbaatar",
  "Tokyo Standard Time": "Asia/Tokyo", "Korea Standard Time": "Asia/Seoul", "Yakutsk Standard Time": "Asia/Yakutsk", "Cen. Australia Standard Time": "Australia/Adelaide", "AUS Central Standard Time": "Australia/Darwin", "E. Australia Standard Time": "Australia/Brisbane", "AUS Eastern Standard Time": "Australia/Sydney", "Tasmania Standard Time": "Australia/Hobart", "West Pacific Standard Time": "Pacific/Port_Moresby", "Vladivostok Standard Time": "Asia/Vladivostok",
  "Central Pacific Standard Time": "Pacific/Guadalcanal", "New Zealand Standard Time": "Pacific/Auckland", "Fiji Standard Time": "Pacific/Fiji", "UTC+12": "Etc/GMT-12", "Tonga Standard Time": "Pacific/Tongatapu", "Samoa Standard Time": "Pacific/Apia",
};

const formats = new Map<string, Intl.DateTimeFormat | null>();
function format(zone: string): Intl.DateTimeFormat | null {
  let f = formats.get(zone);
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    } catch {
      f = null;
    }
    formats.set(zone, f);
  }
  return f;
}

/** A file's name for a zone, as the engine knows it: "Europe/Madrid", Windows' names, and the longer forms some programs write around them. Null: nobody knows it. */
export function zoneNamed(raw: string): string | null {
  const name = raw.trim().replace(/^"|"$/g, "");
  if (WINDOWS[name]) return WINDOWS[name];
  // "/freeassociation.sourceforge.net/Europe/Madrid"
  for (const t of [name, name.match(/[A-Z][A-Za-z_]+\/(?:[A-Z][A-Za-z_-]+\/)?[A-Z][A-Za-z_+-]+\d*$/)?.[0]]) if (t && format(t)) return t;
  return null;
}

/** How far the zone's clock is from UTC at an instant, in ms. */
function offsetAt(ms: number, zone: string): number {
  const p: Record<string, number> = {};
  for (const x of format(zone)!.formatToParts(ms)) if (x.type !== "literal") p[x.type] = Number(x.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

export interface Wall {
  date: ISODate;
  /** minutes since midnight */
  minute: number;
}

/** What the clock says in `to` when it says `w` in `from`. Null on either side: nobody's clock in particular, so it stays. */
export function inZone(w: Wall, from: string | null, to: string | null): Wall {
  if (!from || !to || from === to || !format(from) || !format(to)) return w;
  const wall = toUTC(w.date) + w.minute * 60_000;
  // (twice: the first guess may fall on the other side of a change of the clock)
  const at = wall - offsetAt(wall - offsetAt(wall, from), from);
  const there = at + offsetAt(at, to);
  const date = fromUTC(there);
  return { date, minute: Math.round((there - toUTC(date)) / 60_000) };
}
