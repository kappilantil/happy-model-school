CREATE TABLE IF NOT EXISTS donations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_no TEXT NOT NULL UNIQUE,
  is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
  donor_name TEXT,
  donor_phone TEXT,
  donor_email TEXT,
  message TEXT,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('razorpay', 'cashfree')),
  payment_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (payment_status IN ('PENDING', 'PAID', 'EXPIRED')),
  order_id TEXT NOT NULL UNIQUE,
  gateway_payment_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT donations_contact_privacy_check CHECK (
    (is_anonymous AND donor_name IS NULL AND donor_phone IS NULL AND donor_email IS NULL)
    OR
    (NOT is_anonymous AND donor_name IS NOT NULL AND donor_phone IS NOT NULL AND donor_email IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS donations_payment_status_created_at_idx
  ON donations (payment_status, created_at);

ALTER TABLE donations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE donations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE donations TO service_role;

CREATE OR REPLACE FUNCTION complete_donation_payment(
  p_order_id TEXT,
  p_gateway_payment_id TEXT
)
RETURNS TABLE (receipt_no TEXT, amount NUMERIC)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  donation_row donations%ROWTYPE;
BEGIN
  UPDATE donations
  SET payment_status = 'PAID',
      gateway_payment_id = COALESCE(NULLIF(p_gateway_payment_id, ''), gateway_payment_id)
  WHERE order_id = p_order_id
    AND payment_status = 'PENDING'
  RETURNING * INTO donation_row;

  IF NOT FOUND THEN
    SELECT * INTO donation_row
    FROM donations
    WHERE order_id = p_order_id;

    IF NOT FOUND OR donation_row.payment_status <> 'PAID' THEN
      RAISE EXCEPTION 'Donation order is not pending or already paid.';
    END IF;
  END IF;

  RETURN QUERY SELECT donation_row.receipt_no, donation_row.amount;
END;
$$;

REVOKE ALL ON FUNCTION complete_donation_payment(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION complete_donation_payment(TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
