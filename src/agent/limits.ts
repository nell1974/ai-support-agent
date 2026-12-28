/** Starting values, based on a real chat: one question with its tool calls cost about $0.02, and up to $0.04 since milestone 3. Tune them with real use. */
export const LIMITS = {
  messageChars: 5_000,
  messagesPerChat: 30,
  messagesPerMinute: 10,
  messagesPerDay: 100,
  /** Stops an agent that keeps calling tools without reaching an answer. */
  modelCallsPerMessage: 8,
  replyTokens: 4_000,
  usdPerMessage: 0.25,
  /** `all` is the emergency brake. It is far above normal use, so one company cannot trip it alone. */
  usdPerDay: {
    customers: { user: 1, company: 2, all: 8 },
    // For the future public demo. Visitors have their own money, so they cannot use up the customers' share.
    visitors: { user: 0.5, company: 0.5, all: 1 },
  },
};
export type Limits = typeof LIMITS;

/** A limit was reached. The message is written for the customer. */
export class LimitReached extends Error {}
