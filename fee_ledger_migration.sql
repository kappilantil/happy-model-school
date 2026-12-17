CREATE TABLE IF NOT EXISTS student_fee_charges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admission_no TEXT NOT NULL REFERENCES students(admission_no) ON DELETE CASCADE,
  period TEXT NOT NULL CHECK (period = 'opening' OR period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  description TEXT NOT NULL DEFAULT 'Monthly fee',
  amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  paid_amount NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= amount),
  fee_breakdown JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT student_fee_charges_admission_period_key UNIQUE (admission_no, period)
);

CREATE TABLE IF NOT EXISTS fee_payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fee_transaction_id UUID NOT NULL REFERENCES fee_transactions(id) ON DELETE RESTRICT,
  fee_charge_id UUID NOT NULL REFERENCES student_fee_charges(id) ON DELETE RESTRICT,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fee_payment_allocations_transaction_charge_key UNIQUE (fee_transaction_id, fee_charge_id)
);

CREATE INDEX IF NOT EXISTS student_fee_charges_admission_period_idx
  ON student_fee_charges (admission_no, period);

CREATE INDEX IF NOT EXISTS fee_payment_allocations_charge_idx
  ON fee_payment_allocations (fee_charge_id);

UPDATE fee_transactions
SET status = 'EXPIRED'
WHERE status = 'PENDING'
  AND created_at < NOW() - INTERVAL '30 minutes';

WITH duplicate_checkouts AS (
  SELECT id,
         ROW_NUMBER() OVER (PARTITION BY admission_no ORDER BY created_at DESC, id DESC) AS position
  FROM fee_transactions
  WHERE status = 'PENDING'
    AND admission_no IS NOT NULL
)
UPDATE fee_transactions AS fee_tx
SET status = 'EXPIRED'
FROM duplicate_checkouts
WHERE fee_tx.id = duplicate_checkouts.id
  AND duplicate_checkouts.position > 1;

CREATE UNIQUE INDEX IF NOT EXISTS fee_transactions_one_pending_per_student_key
  ON fee_transactions (admission_no)
  WHERE status = 'PENDING';

INSERT INTO student_fee_charges (admission_no, period, description, amount, fee_breakdown)
SELECT admission_no, 'opening', 'Opening balance before monthly fee tracking', pending_fee, COALESCE(fee_breakdown, '{}'::JSONB)
FROM students
WHERE pending_fee > 0
ON CONFLICT (admission_no, period) DO NOTHING;

UPDATE students AS student
SET pending_fee = COALESCE((
  SELECT SUM(charge.amount - charge.paid_amount)
  FROM student_fee_charges AS charge
  WHERE charge.admission_no = student.admission_no
), 0);

ALTER TABLE student_fee_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_payment_allocations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE student_fee_charges FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE fee_payment_allocations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE student_fee_charges TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE fee_payment_allocations TO service_role;

CREATE OR REPLACE FUNCTION admin_import_student_fee_records(
  p_records JSONB
)
RETURNS TABLE (imported_rows INTEGER, charges_changed INTEGER)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  record_item JSONB;
  admission_value TEXT;
  period_value TEXT;
  student_name_value TEXT;
  class_name_value TEXT;
  parent_name_value TEXT;
  phone_value TEXT;
  description_value TEXT;
  amount_value NUMERIC(10, 2);
  breakdown_value JSONB;
  existing_charge student_fee_charges%ROWTYPE;
  inserted_rows INTEGER := 0;
  changed_charges INTEGER := 0;
BEGIN
  IF p_records IS NULL OR jsonb_typeof(p_records) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Provide a JSON array of student fee records.';
  END IF;

  IF jsonb_array_length(p_records) < 1 OR jsonb_array_length(p_records) > 5000 THEN
    RAISE EXCEPTION 'Provide between 1 and 5,000 student fee records.';
  END IF;

  FOR record_item IN SELECT value FROM jsonb_array_elements(p_records) AS records(value) LOOP
    admission_value := UPPER(TRIM(COALESCE(record_item->>'admission_no', '')));
    period_value := TRIM(COALESCE(record_item->>'period', ''));
    student_name_value := TRIM(COALESCE(record_item->>'student_name', ''));
    class_name_value := TRIM(COALESCE(record_item->>'class_name', ''));
    parent_name_value := TRIM(COALESCE(record_item->>'parent_name', ''));
    phone_value := TRIM(COALESCE(record_item->>'phone', ''));
    description_value := COALESCE(NULLIF(TRIM(record_item->>'description'), ''), 'Monthly fee');
    amount_value := (record_item->>'monthly_fee')::NUMERIC(10, 2);
    breakdown_value := COALESCE(record_item->'fee_breakdown', '{}'::JSONB);

    IF admission_value !~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'
      OR student_name_value = ''
      OR class_name_value = ''
      OR parent_name_value = ''
      OR phone_value = ''
      OR period_value !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
      OR description_value = ''
      OR amount_value IS NULL
      OR jsonb_typeof(breakdown_value) IS DISTINCT FROM 'object'
      OR amount_value < 0 THEN
      RAISE EXCEPTION 'A student fee record contains invalid or missing values.';
    END IF;

    INSERT INTO students (admission_no, student_name, class_name, parent_name, phone, pending_fee, fee_breakdown)
    VALUES (admission_value, student_name_value, class_name_value, parent_name_value, phone_value, 0, breakdown_value)
    ON CONFLICT (admission_no) DO UPDATE
      SET student_name = EXCLUDED.student_name,
          class_name = EXCLUDED.class_name,
          parent_name = EXCLUDED.parent_name,
          phone = EXCLUDED.phone,
          fee_breakdown = EXCLUDED.fee_breakdown;

    INSERT INTO student_fee_charges (admission_no, period, description, amount, fee_breakdown)
    VALUES (admission_value, period_value, description_value, amount_value, breakdown_value)
    ON CONFLICT (admission_no, period) DO NOTHING;

    IF FOUND THEN
      changed_charges := changed_charges + 1;
    ELSE
      SELECT * INTO existing_charge
      FROM student_fee_charges
      WHERE admission_no = admission_value
        AND period = period_value
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Could not load the % fee record for admission number %.', period_value, admission_value;
      END IF;

      IF existing_charge.amount <> amount_value
        OR existing_charge.description <> description_value
        OR existing_charge.fee_breakdown <> breakdown_value THEN
        IF existing_charge.paid_amount > 0 THEN
          RAISE EXCEPTION 'The % fee for admission number % already has a payment and cannot be changed.', period_value, admission_value;
        END IF;

        IF EXISTS (
          SELECT 1
          FROM fee_transactions
          WHERE admission_no = admission_value
            AND status = 'PENDING'
            AND created_at >= NOW() - INTERVAL '30 minutes'
        ) THEN
          RAISE EXCEPTION 'A payment checkout is active for admission number %. Try again after it completes or expires.', admission_value;
        END IF;

        UPDATE student_fee_charges
        SET description = description_value,
            amount = amount_value,
            fee_breakdown = breakdown_value
        WHERE id = existing_charge.id;
        changed_charges := changed_charges + 1;
      END IF;
    END IF;

    UPDATE students AS student
    SET pending_fee = COALESCE((
      SELECT SUM(charge.amount - charge.paid_amount)
      FROM student_fee_charges AS charge
      WHERE charge.admission_no = admission_value
    ), 0)
    WHERE student.admission_no = admission_value;

    inserted_rows := inserted_rows + 1;
  END LOOP;

  RETURN QUERY SELECT inserted_rows, changed_charges;
END;
$$;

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
  charge_row RECORD;
  remaining_amount NUMERIC(10, 2);
  allocation_amount NUMERIC(10, 2);
BEGIN
  SELECT * INTO payment_row
  FROM fee_transactions
  WHERE gateway_order_id = p_gateway_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment order was not found.';
  END IF;

  IF payment_row.status = 'PAID' THEN
    RETURN QUERY SELECT payment_row.receipt_no, payment_row.amount_paid;
    RETURN;
  END IF;

  IF payment_row.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Payment order is not pending or already paid.';
  END IF;

  PERFORM 1
  FROM students
  WHERE admission_no = payment_row.admission_no
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student record for payment does not exist.';
  END IF;

  remaining_amount := payment_row.amount_paid;
  FOR charge_row IN
    SELECT id, amount, paid_amount
    FROM student_fee_charges
    WHERE admission_no = payment_row.admission_no
      AND amount > paid_amount
    ORDER BY CASE WHEN period = 'opening' THEN 0 ELSE 1 END, period, created_at
    FOR UPDATE
  LOOP
    EXIT WHEN remaining_amount <= 0;
    allocation_amount := LEAST(remaining_amount, charge_row.amount - charge_row.paid_amount);

    UPDATE student_fee_charges
    SET paid_amount = paid_amount + allocation_amount
    WHERE id = charge_row.id;

    INSERT INTO fee_payment_allocations (fee_transaction_id, fee_charge_id, amount)
    VALUES (payment_row.id, charge_row.id, allocation_amount);

    remaining_amount := remaining_amount - allocation_amount;
  END LOOP;

  IF remaining_amount > 0 THEN
    RAISE EXCEPTION 'The payment amount exceeds the recorded outstanding fee balance.';
  END IF;

  UPDATE fee_transactions
  SET status = 'PAID',
      gateway_payment_id = COALESCE(NULLIF(p_gateway_payment_id, ''), gateway_payment_id),
      paid_at = NOW()
  WHERE id = payment_row.id
  RETURNING * INTO payment_row;

  UPDATE students AS student
  SET pending_fee = COALESCE((
    SELECT SUM(charge.amount - charge.paid_amount)
    FROM student_fee_charges AS charge
    WHERE charge.admission_no = payment_row.admission_no
  ), 0)
  WHERE student.admission_no = payment_row.admission_no;

  RETURN QUERY SELECT payment_row.receipt_no, payment_row.amount_paid;
END;
$$;

REVOKE ALL ON FUNCTION admin_import_student_fee_records(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_import_student_fee_records(JSONB) TO service_role;
REVOKE ALL ON FUNCTION complete_fee_payment(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION complete_fee_payment(TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
