-- Pagesat me Stripe: referenca unike për çdo pagesë (idempotencë e webhook-ut)
-- dhe ID-ja e abonimit në Stripe për rinovimet/anulimet.
ALTER TABLE payments
  ADD COLUMN stripe_ref VARCHAR(255) NULL,
  ADD UNIQUE KEY uq_payments_stripe_ref (stripe_ref);

ALTER TABLE subscriptions
  ADD COLUMN stripe_subscription_id VARCHAR(255) NULL,
  ADD UNIQUE KEY uq_subscriptions_stripe_id (stripe_subscription_id);
