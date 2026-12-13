# Payment portal setup

The Payment portal supports fee and donation checkout with Razorpay and Cashfree. It starts in sandbox mode; payment keys and the Supabase service-role key must stay on the server and must never be added to browser code or committed.

1. Copy the settings from `.env.example` into the local `.env`, then add the Supabase service-role key and each provider's sandbox credentials. The server-side service-role key is required to look up student fee records without exposing student data through a public Supabase read policy.
2. Set `APP_BASE_URL` to the exact public origin used by the app. For local testing, use `http://localhost:3000`.
3. If the student and transaction tables already exist, run `payment_migration.sql` in the Supabase SQL editor. For a new database, use `supabase_schema.sql`. Run `donations_migration.sql` in the Supabase SQL editor to create the donations ledger and secure payment-completion function; the migration also requests a PostgREST schema-cache reload.
4. Restart the server. Use test credentials with `PAYMENT_ENVIRONMENT=sandbox`; switch to `production` only after configuring live provider credentials and a production `APP_BASE_URL`.

The server creates fee orders using the student's current balance and donation orders using the submitted amount, verifies the provider's final payment status, and only then records receipts. A Cashfree checkout requires a valid 10-digit phone number; anonymous donations must use Razorpay so donor contact details are not requested or stored.
