export const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

// Fixed federal holidays under Article 112 of the Russian Labor Code.
const federalHolidays = new Map([
  ['01-07', 'Рождество Христово'],
  ['02-23', 'День защитника Отечества'],
  ['03-08', 'Международный женский день'],
  ['05-01', 'Праздник Весны и Труда'],
  ['05-09', 'День Победы'],
  ['06-12', 'День России'],
  ['11-04', 'День народного единства'],
]);

export function federalHoliday(date: string) {
  const day = date.slice(5);
  return federalHolidays.get(day) ?? (day >= '01-01' && day <= '01-08' ? 'Новогодние каникулы' : undefined);
}

export function weekStart(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7, 12);
}
