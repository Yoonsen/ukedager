/** ISO weekdays, 1 = Monday. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export const WEEKDAY_NAMES = ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'];
export const WEEKDAY_SHORT = ['man', 'tir', 'ons', 'tor', 'fre', 'lør', 'søn'];

/** One fixed colour per weekday (categorical slots 1–7, validated order); a day keeps its colour everywhere. */
export const WEEKDAY_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'];

/** Colours for words in the bar chart (the same validated order). */
export const SERIES_COLORS = WEEKDAY_COLORS;

export const dayName = (weekday: number) => WEEKDAY_NAMES[weekday - 1];
