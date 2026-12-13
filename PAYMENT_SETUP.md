# Payment gateway setup

The fee portal supports Razorpay and Cashfree checkout. It starts in sandbox mode; payment keys and the Supabase service-role key must stay on the server and must never be added to browser code or committed.

1. Copy the payment settings from `.env.example` into the local `.env`, then add the Supabase service-role key and each provider's sandbox credentials.
2. Set `APP_BASE_URL` to the exact public origin used by the app. For local testing, use `http://localhost:3000`.
3. If the student and transaction tables already exist, run `payment_migration.sql` in the Supabase SQL editor. For a new database, use `supabase_schema.sql`.
4. Restart the server. Use test credentials with `PAYMENT_ENVIRONMENT=sandbox`; switch to `production` only after configuring live provider credentials and a production `APP_BASE_URL`.

The server creates the order using the student's current fee balance, verifies the provider's final payment status, and only then records the receipt and reduces the balance. A Cashfree student record must also contain a valid 10-digit guardian phone number.
