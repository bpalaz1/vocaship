-- Supabase / Postgres idempotency migration for wallet_transactions
-- Prevents duplicate top-ups for the same Paddle transaction_id (reference_id)
-- Run in Supabase SQL Editor.

-- 1. Optional inspection query: check if any duplicate reference_id rows already exist
-- SELECT reference_id, COUNT(*)
-- FROM public.wallet_transactions
-- WHERE tx_type = 'top_up' AND reference_id IS NOT NULL AND reference_id <> ''
-- GROUP BY reference_id
-- HAVING COUNT(*) > 1;

-- 2. Partial UNIQUE index for Paddle/top-up reference IDs (non-blocking for NULL/empty)
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_transactions_topup_reference_id
ON public.wallet_transactions (reference_id)
WHERE tx_type = 'top_up' AND reference_id IS NOT NULL AND reference_id <> '';
