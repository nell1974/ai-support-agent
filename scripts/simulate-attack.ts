import { simulateAttack } from "../src/simulation.ts";

const { bot, customer, usdWithoutLimits, usdSpent } = await simulateAttack();
console.log(`One simulated day, without the real model:
  Spam bot at Juniper & Oak:    ${bot.sent} messages sent, ${bot.answered} answered
  Customer at Marlow Ceramics:  ${customer.sent} questions sent, ${customer.answered} answered
  AI cost without limits:       $${usdWithoutLimits.toFixed(2)} (calculated)
  AI cost with limits:          $${usdSpent.toFixed(2)}`);
