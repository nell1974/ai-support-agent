export const LANGUAGES = ["en", "pl", "uk"] as const;
export type Language = (typeof LANGUAGES)[number];

export const toLanguage = (value: unknown): Language => (LANGUAGES.includes(value as Language) ? (value as Language) : "en");

export type ExportKind = "orders" | "products" | "customers";

interface Texts {
  retry(kind: ExportKind, exportId: string, seconds: number, before: number): string;
  ticket(subject: string): string;
  retried(newId: string): string;
  ticketOpen(number: string): string;
  /** Follows the result of an action when the model could not answer. */
  noReply: string;
}

/**
 * The sentences that code writes for the customer around an action. The customer must be able to read what they
 * confirm, and the model must not be the one who translates it.
 */
export const TEXTS: Record<Language, Texts> = {
  en: {
    retry: (kind, exportId, seconds, before) =>
      `Start the ${kind} export ${exportId} again from the beginning, with ${seconds} seconds allowed per attachment instead of ${before}.`,
    ticket: (subject) => `Open a ticket for the support team: "${subject}". They will also see this chat and what was checked.`,
    retried: (newId) => `The export was started again as ${newId} and is queued.`,
    ticketOpen: (number) => `Your ticket ${number} is open.`,
    noReply: "I could not write a longer answer just now, but you can keep chatting.",
  },
  pl: {
    retry: (kind, exportId, seconds, before) =>
      `Ponowne uruchomienie od początku eksportu ${{ orders: "zamówień", products: "produktów", customers: "klientów" }[kind]} ${exportId}, ` +
      `z limitem ${seconds} sekund na załącznik zamiast ${before}.`,
    ticket: (subject) => `Otwarcie zgłoszenia dla zespołu wsparcia: „${subject}”. Zespół zobaczy też ten czat i listę tego, co zostało sprawdzone.`,
    retried: (newId) => `Eksport uruchomiono ponownie jako ${newId}. Czeka w kolejce.`,
    ticketOpen: (number) => `Twoje zgłoszenie ${number} jest otwarte.`,
    noReply: "Nie udało się teraz przygotować dłuższej odpowiedzi, ale można pisać dalej.",
  },
  uk: {
    retry: (kind, exportId, seconds, before) =>
      `Повторний запуск від початку експорту ${{ orders: "замовлень", products: "товарів", customers: "клієнтів" }[kind]} ${exportId}, ` +
      `з лімітом ${seconds} секунд на вкладення замість ${before}.`,
    ticket: (subject) => `Відкриття звернення до служби підтримки: «${subject}». Команда також побачить цей чат і перелік того, що було перевірено.`,
    retried: (newId) => `Експорт запущено знову як ${newId}. Він чекає в черзі.`,
    ticketOpen: (number) => `Ваше звернення ${number} відкрито.`,
    noReply: "Зараз не вдалося підготувати докладнішу відповідь, але можна писати далі.",
  },
};
