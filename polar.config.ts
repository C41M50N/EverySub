import { defineConfig, usd } from '@polar-sh/config';

import { PLAN_LIMITS, PLAN_PRICING } from './src/features/plans/config';

export default defineConfig({
  benefits: ({ flag }) => ({
    pro: flag('Pro'),
  }),
  products: ({ product, fixed }) => ({
    pro_monthly: product('EverySub Pro Monthly')
      .description(
        `Up to ${PLAN_LIMITS.pro.maxCollections} collections, ${PLAN_LIMITS.pro.maxSubscriptions} subscriptions, renewal reminders and monthly overviews, and up to ${PLAN_LIMITS.pro.smartImport.monthlySuccesses} smart imports a month.`,
      )
      .prices(fixed().amount(usd(PLAN_PRICING.pro.monthlyPriceUsd)))
      .recurring('monthly')
      .grants(['pro']),
    pro_annual: product('EverySub Pro Annual')
      .description(`Everything in Pro, billed once a year (save ${PLAN_PRICING.pro.annualDiscountPercent}%).`)
      .prices(fixed().amount(usd(PLAN_PRICING.pro.annualPriceUsd)))
      .recurring('yearly')
      .grants(['pro']),
  }),
  settings: {
    payments: {
      currency: 'usd',
      tax: 'location',
    },
    subscriptions: {
      allowMultipleSubscriptions: false,
      prorationBehavior: 'prorate',
      benefitRevocationGracePeriod: '7 days',
    },
    customerPortal: {
      allowPlanChanges: true,
      allowPausing: false,
      allowEmailChanges: false,
    },
    customerNotifications: {
      sendOrderConfirmation: true,
      sendSubscriptionConfirmation: true,
      sendRenewalReminder: true,
      sendSubscriptionCycled: true,
      sendCardExpiring: true,
      sendSubscriptionPastDue: true,
      sendSubscriptionUpdated: true,
      sendSubscriptionCanceled: true,
      sendSubscriptionUncanceled: true,
      sendSubscriptionRevoked: true,
    },
  },
});
