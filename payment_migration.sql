ALTER TABLE fee_transactions
  ADD COLUMN IF NOT EXISTS gateway_order_id TEXT,
  ADD COLUMN IF NOT EXISTS gateway_payment_id TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE fee_transactions
  ALTER COLUMN status SET DEFAULT 'PENDING',
  ALTER COLUMN paid_at DROP DEFAULT;

CREATE UNIQUE INDEX IF NOT EXISTS fee_transactions_gateway_order_id_key
  ON fee_transactions (gateway_order_id)
  WHERE gateway_order_id IS NOT NULL;

CREATE OR REPLACE FUNCTION complete_fee_payment(
  p_gateway_order_id TEXT,
  p_gateway_payment_id TEXT
)
RETURNS TABLE (receipt_no TEXT, amount_paid NUMERIC)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  payment_row fee_transactions%ROWTYPE;
BEGIN
  UPDATE fee_transactions
  SET status = 'PAID',
      gateway_payment_id = COALESCE(NULLIF(p_gateway_payment_id, ''), gateway_payment_id),
      paid_at = NOW()
  WHERE gateway_order_id = p_gateway_order_id
    AND status = 'PENDING'
  RETURNING * INTO payment_row;

  IF FOUND THEN
    UPDATE students
    SET pending_fee = GREATEST(pending_fee - payment_row.amount_paid, 0)
    WHERE admission_no = payment_row.admission_no;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Student record for payment does not exist.';
    END IF;
  ELSE
    SELECT * INTO payment_row
    FROM fee_transactions
    WHERE gateway_order_id = p_gateway_order_id;

    IF NOT FOUND OR payment_row.status <> 'PAID' THEN
      RAISE EXCEPTION 'Payment order is not pending or already paid.';
    END IF;
  END IF;

  RETURN QUERY SELECT payment_row.receipt_no, payment_row.amount_paid;
END;
$$;

REVOKE ALL ON FUNCTION complete_fee_payment(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION complete_fee_payment(TEXT, TEXT) TO service_role;
