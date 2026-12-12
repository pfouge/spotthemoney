export declare const EXTRA_CLOSURES: { date: string; why: string }[];
export declare function dayOfWeek(day: string): number;
export declare function addDays(day: string, n: number): string;
export declare function federalHolidays(year: number): string[];
export declare function isHoliday(day: string): boolean;
export declare function isWeekend(day: string): boolean;
export declare function isBusinessDay(day: string): boolean;
export declare function businessDaysAfter(day: string, today: string): number;
export declare function weekdaysBetween(from: string, to: string): string[];
