CREATE TABLE students (
  admission_no TEXT PRIMARY KEY,
  student_name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  parent_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  pending_fee NUMERIC(10, 2) NOT NULL DEFAULT 0,
  fee_breakdown JSONB NOT NULL
);

CREATE TABLE fee_transactions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  receipt_no TEXT UNIQUE NOT NULL,
  admission_no TEXT REFERENCES students(admission_no),
  amount_paid NUMERIC(10, 2) NOT NULL,
  payment_mode TEXT NOT NULL,
  gateway_order_id TEXT,
  gateway_payment_id TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);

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

-- Sample test record for testing the Fee Portal
INSERT INTO students (admission_no, student_name, class_name, parent_name, phone, pending_fee, fee_breakdown)
VALUES (
  'HMS2026-104',
  'Aarav Malik',
  'Class VI - A',
  'Rajesh Malik',
  '98120XXXXX',
  3600.00,
  '{"Tuition Fee (Q3)": 2700, "Computer & Lab Fee": 500, "Sports & Activities": 400}'
);
