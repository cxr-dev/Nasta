import type { Departure } from '../types/departure';
import type { TransportType } from '../types/page';
import { isExternalTimetableStop } from '../lib/sourceClassification';

type StopKey = 'luma_brygga' | 'barnangsbryggan' | 'henriksdalsbryggan';

interface TimetableEntry {
  time: string;
  line: string;
  destination: string;
  directionCode: number;
  transportType: TransportType;
}

interface Timetable {
  weekdays: TimetableEntry[];
  weekends: TimetableEntry[];
}

const timetables: Record<StopKey, Timetable> = {
  luma_brygga: {
    weekdays: generateTimes([
      '06:05', '06:25', '06:45',
      '07:05', '07:15', '07:25', '07:35', '07:45', '07:55',
      '08:05', '08:15', '08:25', '08:35', '08:45', '08:55',
      '09:05', '09:25', '09:45',
      '10:05', '10:25', '10:45',
      '11:05', '11:25', '11:45',
      '12:05', '12:25', '12:45',
      '13:05', '13:25', '13:45',
      '14:05', '14:25', '14:45',
      '15:05', '15:25', '15:45', '15:55',
      '16:05', '16:15', '16:25', '16:35', '16:45', '16:55',
      '17:05', '17:15', '17:25', '17:35', '17:45', '17:55',
      '18:05', '18:25', '18:45',
      '19:05', '19:25', '19:45',
      '20:05', '20:25', '20:45',
      '21:05', '21:25', '21:45',
      '22:05', '22:25', '22:45',
      '23:05', '23:25', '23:45'
    ], 'SJO', 'Henriksdalsbryggan', 1, 'boat'),
    weekends: generateTimes([
      '08:05', '08:25', '08:45',
      '09:05', '09:25', '09:45',
      '10:05', '10:25', '10:45',
      '11:05', '11:25', '11:45',
      '12:05', '12:25', '12:45',
      '13:05', '13:25', '13:45',
      '14:05', '14:25', '14:45',
      '15:05', '15:25', '15:45',
      '16:05', '16:25', '16:45',
      '17:05', '17:25', '17:45',
      '18:05', '18:25', '18:45',
      '19:05', '19:25', '19:45',
      '20:05', '20:25', '20:45',
      '21:05', '21:25', '21:45',
      '22:05', '22:25', '22:45',
      '23:05', '23:25', '23:45'
    ], 'SJO', 'Henriksdalsbryggan', 1, 'boat'),
  },
  barnangsbryggan: {
    weekdays: generateTimes([
      '06:00', '06:20', '06:40',
      '07:00', '07:10', '07:20', '07:30', '07:40', '07:50',
      '08:00', '08:10', '08:20', '08:30', '08:40', '08:50',
      '09:00', '09:20', '09:40',
      '10:00', '10:20', '10:40',
      '11:00', '11:20', '11:40',
      '12:00', '12:20', '12:40',
      '13:00', '13:20', '13:40',
      '14:00', '14:20', '14:40',
      '15:00', '15:20', '15:40', '15:50',
      '16:00', '16:10', '16:20', '16:30', '16:40', '16:50',
      '17:00', '17:10', '17:20', '17:30', '17:40', '17:50',
      '18:00', '18:20', '18:40',
      '19:00', '19:20', '19:40',
      '20:00', '20:20', '20:40',
      '21:00', '21:20', '21:40',
      '22:00', '22:20', '22:40',
      '23:00', '23:20', '23:40'
    ], 'SJO', 'Lumabryggan', 1, 'boat').concat(
      generateTimes([
        '06:10', '06:30', '06:50',
        '07:10', '07:20', '07:30', '07:40', '07:50',
        '08:10', '08:20', '08:30', '08:40', '08:50',
        '09:10', '09:30', '09:50',
        '10:10', '10:30', '10:50',
        '11:10', '11:30', '11:50',
        '12:10', '12:30', '12:50',
        '13:10', '13:30', '13:50',
        '14:10', '14:30', '14:50',
        '15:10', '15:30', '15:50',
        '16:10', '16:20', '16:30', '16:40', '16:50',
        '17:10', '17:20', '17:30', '17:40', '17:50',
        '18:10', '18:30', '18:50',
        '19:10', '19:30', '19:50',
        '20:10', '20:30', '20:50',
        '21:10', '21:30', '21:50',
        '22:10', '22:30', '22:50',
        '23:10', '23:30', '23:50'
      ], 'SJO', 'Henriksdalsbryggan', 2, 'boat')
    ),
    weekends: generateTimes([
      '08:00', '08:20', '08:40',
      '09:00', '09:20', '09:40',
      '10:00', '10:20', '10:40',
      '11:00', '11:20', '11:40',
      '12:00', '12:20', '12:40',
      '13:00', '13:20', '13:40',
      '14:00', '14:20', '14:40',
      '15:00', '15:20', '15:40',
      '16:00', '16:20', '16:40',
      '17:00', '17:20', '17:40',
      '18:00', '18:20', '18:40',
      '19:00', '19:20', '19:40',
      '20:00', '20:20', '20:40',
      '21:00', '21:20', '21:40',
      '22:00', '22:20', '22:40',
      '23:00', '23:20', '23:40'
    ], 'SJO', 'Lumabryggan', 1, 'boat').concat(
      generateTimes([
        '08:10', '08:30', '08:50',
        '09:10', '09:30', '09:50',
        '10:10', '10:30', '10:50',
        '11:10', '11:30', '11:50',
        '12:10', '12:30', '12:50',
        '13:10', '13:30', '13:50',
        '14:10', '14:30', '14:50',
        '15:10', '15:30', '15:50',
        '16:10', '16:30', '16:50',
        '17:10', '17:30', '17:50',
        '18:10', '18:30', '18:50',
        '19:10', '19:30', '19:50',
        '20:10', '20:30', '20:50',
        '21:10', '21:30', '21:50',
        '22:10', '22:30', '22:50',
        '23:10', '23:30', '23:50'
      ], 'SJO', 'Henriksdalsbryggan', 2, 'boat')
    ),
  },
  henriksdalsbryggan: {
    weekdays: generateTimes([
      '06:10', '06:30', '06:50',
      '07:00', '07:10', '07:20', '07:30', '07:40', '07:50',
      '08:00', '08:10', '08:20', '08:30', '08:40', '08:50',
      '09:00', '09:10', '09:30', '09:50',
      '10:10', '10:30', '10:50',
      '11:10', '11:30', '11:50',
      '12:10', '12:30', '12:50',
      '13:10', '13:30', '13:50',
      '14:10', '14:30', '14:50',
      '15:10', '15:30', '15:50',
      '16:00', '16:10', '16:20', '16:30', '16:40', '16:50',
      '17:00', '17:10', '17:20', '17:30', '17:40', '17:50',
      '18:00', '18:10', '18:30', '18:50',
      '19:10', '19:30', '19:50',
      '20:10', '20:30', '20:50',
      '21:10', '21:30', '21:50',
      '22:10', '22:30', '22:50',
      '23:10', '23:30', '23:50'
    ], 'SJO', 'Barnängsbryggan', 1, 'boat'),
    weekends: generateTimes([
      '08:10', '08:30', '08:50',
      '09:10', '09:30', '09:50',
      '10:10', '10:30', '10:50',
      '11:10', '11:30', '11:50',
      '12:10', '12:30', '12:50',
      '13:10', '13:30', '13:50',
      '14:10', '14:30', '14:50',
      '15:10', '15:30', '15:50',
      '16:10', '16:30', '16:50',
      '17:10', '17:30', '17:50',
      '18:10', '18:30', '18:50',
      '19:10', '19:30', '19:50',
      '20:10', '20:30', '20:50',
      '21:10', '21:30', '21:50',
      '22:10', '22:30', '22:50',
      '23:10', '23:30', '23:50'
    ], 'SJO', 'Barnängsbryggan', 1, 'boat'),
  },
};

function generateTimes(
  times: string[],
  line: string,
  destination: string,
  directionCode: number,
  transportType: TransportType
): TimetableEntry[] {
  return times.map(time => ({
    time,
    line,
    destination,
    directionCode,
    transportType,
  }));
}

// SJOSTAD_KEYS removed — only `sourceClassification.ts` should be the single source of truth

export function isSjostadstrafikenStop(stopName: string): boolean {
  // Delegate to shared source classification for consistent matching
  return isExternalTimetableStop(stopName);
}

export function getStopKey(stopName: string): StopKey | null {
  const normalized = stopName.toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  
  if (normalized.includes('luma')) return 'luma_brygga';
  if (normalized.includes('barn')) return 'barnangsbryggan';
  if (normalized.includes('henrik')) return 'henriksdalsbryggan';
  return null;
}

const stockholmClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
});
const dayMs = 86_400_000;

function stockholmServiceTime(now: Date) {
  const parts = stockholmClock.formatToParts(now);
  const number = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(part => part.type === type)?.value);
  return {
    // Encode the Stockholm civil date as UTC midnight so adding a day is DST-independent.
    day: Date.UTC(number('year'), number('month') - 1, number('day')),
    minutes: number('hour') * 60 + number('minute'),
  };
}

function easterSunday(year: number): number {
  // Gregorian Easter, J.-M. Oudin's algorithm: https://aa.usno.navy.mil/faq/easter
  const div = (value: number, divisor: number) => Math.trunc(value / divisor);
  const century = div(year, 100);
  const goldenYear = year % 19;
  const lunarCorrection = div(century - 17, 25);
  let epact = (century - div(century, 4) - div(century - lunarCorrection, 3) + 19 * goldenYear + 15) % 30;
  epact -= div(epact, 28) * (1 - div(epact, 28) * div(29, epact + 1) * div(21 - goldenYear, 11));
  const weekday = (year + div(year, 4) + epact + 2 - century + div(century, 4)) % 7;
  const offset = epact - weekday;
  const month = 3 + div(offset + 40, 44);
  return Date.UTC(year, month - 1, offset + 28 - 31 * div(month, 4));
}

const fixedHolidays = new Set(['1/1', '1/6', '5/1', '6/6', '12/25', '12/26']);
const easterHolidayOffsets = new Set([-2, 1, 39]); // Good Friday, Easter Monday, Ascension Day.

function usesWeekendService(serviceDay: number): boolean {
  const date = new Date(serviceDay);
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return true;

  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  if (fixedHolidays.has(`${month}/${day}`)) return true;

  // Ressel also runs weekend service on Christmas Eve, New Year's Eve and Midsummer Eve.
  if (month === 12 && (day === 24 || day === 31)) return true;
  if (weekday === 5 && month === 6 && day >= 19 && day <= 25) return true;

  return easterHolidayOffsets.has((serviceDay - easterSunday(date.getUTCFullYear())) / dayMs);
}

function scheduleForDay(table: Timetable, serviceDay: number): TimetableEntry[] {
  return usesWeekendService(serviceDay) ? table.weekends : table.weekdays;
}

export function getNextDepartures(stopName: string, count: number = 2): Departure[] {
  const key = getStopKey(stopName);
  if (!key) return [];
  
  const { day, minutes: currentTimeMins } = stockholmServiceTime(new Date());
  const schedule = scheduleForDay(timetables[key], day);

  const departures: Departure[] = [];
  
  for (const entry of schedule) {
    const [hours, mins] = entry.time.split(':').map(Number);
    const entryTimeMins = hours * 60 + mins;
    const minutesUntil = entryTimeMins - currentTimeMins;
    
    if (minutesUntil >= 0) {
      departures.push({
        line: entry.line,
        lineName: "Sjöstadstrafiken",
        destination: entry.destination,
        direction_code: entry.directionCode,
        minutes: minutesUntil,
        time: entry.time,
        transportType: entry.transportType,
      });
      
      if (departures.length >= count) break;
    }
  }
  
  return departures;
}

export function getFirstTomorrowDeparture(
  stopName: string,
  line: string,
  directionCode: number
): { time: string } | null {
  const key = getStopKey(stopName);
  if (!key) return null;

  const { day } = stockholmServiceTime(new Date());
  const schedule = scheduleForDay(timetables[key], day + dayMs);

  const first = schedule.find(e => e.line === line && e.directionCode === directionCode);
  return first ? { time: first.time } : null;
}
