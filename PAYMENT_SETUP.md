# Payment portal setup

The Payment portal supports fee and donation checkout with Razorpay and Cashfree. It starts in sandbox mode; payment keys and the Supabase service-role key must stay on the server and must never be added to browser code or committed.

1. Copy the settings from `.env.example` into the local `.env`, then add the Supabase service-role key and each provider's sandbox credentials. The server-side service-role key is required to look up student fee records without exposing student data through a public Supabase read policy.
2. Set `APP_BASE_URL` to the exact public origin used by the app. For local testing, use `http://localhost:3000`.
3. If the student and transaction tables already exist, run `payment_migration.sql` in the Supabase SQL editor. For a new database, use `supabase_schema.sql`. Run `donations_migration.sql` in the Supabase SQL editor to create the donations ledger and secure payment-completion function.
4. Run `fee_ledger_migration.sql` after the students and fee transaction tables exist. It converts each current outstanding balance into an opening-balance charge and enables monthly charges and payment allocation. The migration requests a PostgREST schema-cache reload.
5. Run `site_cms_migration.sql` in Supabase to create the website content table and public `site-media` Storage bucket. This is where Site Management uploads photos; they are not stored on the app server and survive deployments. Only the server-side service-role client can upload, replace, or remove files.
6. Restart the server. Use test credentials with `PAYMENT_ENVIRONMENT=sandbox`; switch to `production` only after configuring live provider credentials and a production `APP_BASE_URL`.

The server creates fee orders using the student's current balance and donation orders using the submitted amount, verifies the provider's final payment status, and only then records receipts. A Cashfree checkout requires a valid 10-digit phone number; anonymous donations must use Razorpay so donor contact details are not requested or stored.

## Admin dashboard and fee imports

1. Add `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and a random `ADMIN_SESSION_SECRET` (at least 32 characters) to the server environment. For local testing, use an account you control; for production, set `ADMIN_EMAIL` to the one authorized school account ending in `@happymodel.edu.in`. The dashboard matches this exact email and password; it does not permit public or domain-wide sign-up.
2. Restart the server and open `/admin` (also linked in the homepage footer). Admin access uses an HTTP-only, same-site session cookie. Keep the password and session secret private, use HTTPS in production, and rotate the password if it is exposed.
3. Use the dashboard's **Site Management** tab to edit supported Home, Campus & Life, CSR, Contact, and About text, update contact details, and upload or restore photos. Uploaded photos accept JPEG, PNG, or WebP up to 5 MB. **Fee Management** keeps the monthly import and student-record tools.
4. Download the dashboard's `.xlsx` template. Required columns are `admission_no`, `student_name`, `class_name`, `parent_name`, `phone`, `period` (`YYYY-MM`), and `monthly_fee`. Optional columns are `description` and `fee_breakdown` (a JSON object of fee labels and numeric amounts).
5. Upload one row per student and month. The same student may appear for different months, but duplicate admission-number/month pairs in one workbook are rejected. Re-uploading an unchanged month is safe and will not charge it twice. A month with payment already allocated cannot be altered; unpaid charges can be corrected unless a checkout is active. The whole workbook is saved atomically; any invalid row cancels the import. Uploads accept `.xlsx` files up to 5 MB and 5,000 rows.
6. Payments are allocated automatically to the oldest unpaid month first. The admin dashboard lists each month’s billed, paid, and remaining amount. You can also add a month manually for an existing student; use the same admission number and enter the new period.
7. A student with any fee transaction history cannot be deleted, preserving audit and receipt records. Students without transaction history can be deleted individually along with their monthly charges.

After a payment is confirmed, the Payment page provides a signed PDF receipt download. Download links expire after 30 days; the receipt itself can be saved and retained.
