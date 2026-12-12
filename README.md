# Las Delicias de Jaimito

Bilingual Next.js storefront for [25 Howe Ave, Passaic](https://www.deliciasdejaimito.net/). Install with `npm ci`. Use `npm run dev`, `sh tests/run.sh` and `npm run build`. The public catalog is in `app/menu.json`. Maintain option IDs and review the menu against the restaurant before changing prices.

## Orders

Customers send pickup and delivery requests through WhatsApp. The restaurant confirms the final total. The form opens WhatsApp with a draft, leaving the send action to the customer. It does not collect a card or confirm payment. The previous EpiPay link remains in the footer. EpiPay and WhatsApp do not collect the Stripe platform fee.

## Direct card payments

Disabled by default. Only enable pickup after the merchant has completed Stripe-hosted onboarding, merchant processing fees and the fixed USD 2 per transaction application fee are agreed, and the seller, destination and tax settings have been verified. Orders with custom notes or delivery require restaurant confirmation. The restaurant must approve the pickup workflow and hours before going live.

Configure the following as private server environment variables. Never commit actual values.

- JAIMITO_MODE selects test on preview or live on production. Leave unset to keep card acceptance off.
- STRIPE_PLATFORM_ACCOUNT and STRIPE_CONNECTED_ACCOUNT identify the approved platform and merchant respectively. STRIPE_SECRET_KEY is the matching Connect platform server key. Never use it from the client.
- JAIMITO_PAYOUT_FINGERPRINT is the verified Stripe fingerprint of the agreed default USD payout bank. If the platform cannot verify it, checkout stays off. Do not use the bank number.
- JAIMITO_TAX_RATE_ID is the merchant's reviewed exclusive tax rate for eligible pickup items. Confirm tax treatment and exclude any products requiring separate handling before activation.
- STRIPE_CONNECT_WEBHOOK_SECRET verifies connected-account events sent to /api/webhook. Subscribe to checkout.session.completed and checkout.session.async_payment_succeeded. This is a Connect webhook.
- JAIMITO_ORDER_ENDPOINT and JAIMITO_ORDER_SIGNING_KEY configure the private HTTPS order receiver. Deploy and verify the receiver before activation. Use at least 32 random bytes for signing. The receiver must verify HMAC-SHA256 over X-Timestamp + "." + raw body with a short replay window. Validate store, mode and fixed destination. Atomically queue each Idempotency-Key once and acknowledge with JSON containing accepted equal to that key. Return the same receipt on retries. Route test orders to a simulator. Send only production orders to the approved WhatsApp destination. Alert staff on delivery failures and reconcile refunds separately. Do not attach this endpoint directly to any existing voice workflow.
- Exercise Checkout, webhook replay, notification and payout reconciliation in a separate sandbox before going live. Local unit tests use simulated events and no live keys.

No account, customer records, API keys, bank information or payment link is stored in the repository. A client return URL never triggers order fulfillment.
