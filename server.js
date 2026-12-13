require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(express.json());

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);
const paymentDb = process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  : null;

const PAYMENT_EXPIRY_MINUTES = 30;

function paymentEnvironment() {
  const environment = process.env.PAYMENT_ENVIRONMENT || 'sandbox';
  if (!['sandbox', 'production'].includes(environment)) {
    throw new Error('PAYMENT_ENVIRONMENT must be sandbox or production.');
  }
  return environment;
}

function appBaseUrl() {
  const value = process.env.APP_BASE_URL;
  if (!value) throw new Error('APP_BASE_URL is required for payment checkout.');

  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('APP_BASE_URL must use HTTP or HTTPS.');
  }
  return url.origin;
}

function providerCredentials(provider) {
  const environment = paymentEnvironment();

  if (provider === 'razorpay') {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      throw new Error('Razorpay is not configured. Add its server-side API keys to .env.');
    }
    if (environment === 'sandbox' && !keyId.startsWith('rzp_test_')) {
      throw new Error('Use Razorpay test keys while PAYMENT_ENVIRONMENT is sandbox.');
    }
    if (environment === 'production' && !keyId.startsWith('rzp_live_')) {
      throw new Error('Use Razorpay live keys when PAYMENT_ENVIRONMENT is production.');
    }
    return { environment, keyId, keySecret };
  }

  if (provider === 'cashfree') {
    const clientId = process.env.CASHFREE_CLIENT_ID;
    const clientSecret = process.env.CASHFREE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      throw new Error('Cashfree is not configured. Add its server-side API keys to .env.');
    }
    return { environment, clientId, clientSecret };
  }

  throw new Error('Choose a supported payment gateway.');
}

function paymentAdmin(res) {
  if (!paymentDb) {
    res.status(503).json({
      error: 'Payments are not configured. Add SUPABASE_SERVICE_ROLE_KEY to the server environment.'
    });
    return null;
  }
  return paymentDb;
}

function amountInPaise(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

async function gatewayRequest(url, options) {
  const response = await fetch(url, options);
  const text = await response.text();
  let payload = {};

  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { message: 'The payment provider returned an unreadable response.' };
    }
  }

  if (!response.ok) {
    const error = new Error(payload.message || payload.error_description || `Payment provider returned HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

function cashfreeApiBase(environment) {
  return environment === 'production'
    ? 'https://api.cashfree.com/pg'
    : 'https://sandbox.cashfree.com/pg';
}

function cashfreeHeaders(credentials, idempotencyKey) {
  const headers = {
    'Content-Type': 'application/json',
    'x-api-version': '2023-08-01',
    'x-client-id': credentials.clientId,
    'x-client-secret': credentials.clientSecret
  };
  if (idempotencyKey) headers['x-idempotency-key'] = idempotencyKey;
  return headers;
}

async function createGatewayOrder(provider, student, receiptNo, amountPaise, credentials) {
  const amount = amountPaise / 100;
  const baseUrl = appBaseUrl();
  const expiry = new Date(Date.now() + PAYMENT_EXPIRY_MINUTES * 60 * 1000);

  if (provider === 'razorpay') {
    const auth = Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64');
    const order = await gatewayRequest('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: receiptNo,
        expire_by: Math.floor(expiry.getTime() / 1000),
        notes: { admission_no: student.admission_no }
      })
    });

    return {
      orderId: order.id,
      checkout: { keyId: credentials.keyId, amount: order.amount, currency: order.currency }
    };
  }

  const phone = String(student.phone || '').replace(/\D/g, '');
  if (!/^\d{10}$/.test(phone)) {
    throw new Error('A valid 10-digit guardian phone number is required for Cashfree checkout. Please contact the school office to update the record.');
  }

  const orderId = `HMS${Date.now()}${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const order = await gatewayRequest(`${cashfreeApiBase(credentials.environment)}/orders`, {
    method: 'POST',
    headers: cashfreeHeaders(credentials, crypto.randomUUID()),
    body: JSON.stringify({
      order_id: orderId,
      order_amount: amount,
      order_currency: 'INR',
      customer_details: {
        customer_id: `student_${student.admission_no.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        customer_name: student.student_name,
        customer_phone: phone
      },
      order_meta: {
        return_url: `${baseUrl}/fees?payment=cashfree&order_id={order_id}`
      },
      order_expiry_time: expiry.toISOString(),
      order_note: 'Happy Model School fee payment'
    })
  });

  if (!order.payment_session_id) {
    throw new Error('Cashfree did not return a checkout session. Please try again.');
  }

  return {
    orderId: order.order_id,
    checkout: { paymentSessionId: order.payment_session_id }
  };
}

async function getPendingTransaction(db, provider, orderId) {
  const { data, error } = await db
    .from('fee_transactions')
    .select('receipt_no, admission_no, amount_paid, payment_mode, gateway_order_id, status')
    .eq('gateway_order_id', orderId)
    .eq('payment_mode', provider)
    .maybeSingle();

  if (error) throw new Error(`Could not load the payment record: ${error.message}`);
  if (!data) throw new Error('Payment order was not found.');
  return data;
}

async function verifyRazorpayPayment(transaction, body, credentials) {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = body;
  if (orderId !== transaction.gateway_order_id || !paymentId || !/^[a-f\d]{64}$/i.test(signature || '')) {
    throw new Error('Payment verification details are invalid.');
  }

  const expected = crypto
    .createHmac('sha256', credentials.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const expectedBytes = Buffer.from(expected, 'hex');
  const signatureBytes = Buffer.from(signature, 'hex');
  if (expectedBytes.length !== signatureBytes.length || !crypto.timingSafeEqual(expectedBytes, signatureBytes)) {
    throw new Error('Razorpay payment signature could not be verified.');
  }

  const auth = Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64');
  const payment = await gatewayRequest(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Basic ${auth}` }
  });

  if (
    payment.order_id !== orderId ||
    payment.amount !== amountInPaise(transaction.amount_paid) ||
    payment.currency !== 'INR' ||
    payment.status !== 'captured'
  ) {
    throw new Error('Razorpay has not confirmed a captured payment for this fee order.');
  }
  return payment.id;
}

async function verifyCashfreePayment(transaction, body, credentials) {
  const orderId = body.order_id;
  if (!orderId || orderId !== transaction.gateway_order_id) {
    throw new Error('Payment verification details are invalid.');
  }

  const base = cashfreeApiBase(credentials.environment);
  const headers = cashfreeHeaders(credentials);
  const order = await gatewayRequest(`${base}/orders/${encodeURIComponent(orderId)}`, { headers });
  if (
    order.order_status !== 'PAID' ||
    order.order_currency !== 'INR' ||
    amountInPaise(order.order_amount) !== amountInPaise(transaction.amount_paid)
  ) {
    throw new Error('Cashfree has not confirmed a paid order for this fee amount.');
  }

  const payments = await gatewayRequest(`${base}/orders/${encodeURIComponent(orderId)}/payments`, { headers });
  const payment = payments.find((item) =>
    item.payment_status === 'SUCCESS' &&
    item.payment_currency === 'INR' &&
    amountInPaise(item.payment_amount) === amountInPaise(transaction.amount_paid)
  );
  if (!payment) throw new Error('Cashfree has not confirmed a successful payment for this fee amount.');
  return String(payment.cf_payment_id);
}

async function recordConfirmedPayment(db, transaction, provider, paymentId) {
  const { data, error } = await db.rpc('complete_fee_payment', {
    p_gateway_order_id: transaction.gateway_order_id,
    p_gateway_payment_id: paymentId
  });
  if (error) throw new Error(`The gateway confirmed payment, but the school ledger could not be updated: ${error.message}`);

  const receipt = Array.isArray(data) ? data[0] : data;
  if (!receipt) throw new Error('The gateway confirmed payment, but no receipt was returned from the school ledger.');
  return {
    success: true,
    receipt: {
      receipt_no: receipt.receipt_no,
      amount_paid: receipt.amount_paid,
      payment_mode: provider
    }
  };
}

// Explicit routes for clean multi-page URLs
const cleanPages = ['about', 'campus', 'csr', 'fees', 'contact', 'legal'];
cleanPages.forEach((route) => {
  app.get(`/${route}`, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', `${route}.html`));
  });
});

// Serve static CSS, JS, and images
app.use(express.static(path.join(__dirname, 'public')));

// API: Fetch student fee dues by Admission Number
app.get('/api/fees/:admissionNo', async (req, res) => {
  const { admissionNo } = req.params;
  const { data, error } = await supabase
    .from('students')
    .select('*')
    .eq('admission_no', admissionNo.trim().toUpperCase())
    .single();

  if (error || !data) {
    return res.status(404).json({ error: 'Student Admission Number not found.' });
  }
  res.json(data);
});

app.post('/api/payments/:provider/orders', async (req, res) => {
  const { provider } = req.params;
  const admissionNo = String(req.body.admission_no || '').trim().toUpperCase();
  if (!admissionNo || req.body.policy_agreed !== true) {
    return res.status(400).json({ error: 'Verify the admission number and accept the payment policies before continuing.' });
  }

  const db = paymentAdmin(res);
  if (!db) return;

  try {
    const credentials = providerCredentials(provider);
    const { data: student, error: studentError } = await db
      .from('students')
      .select('admission_no, student_name, phone, pending_fee')
      .eq('admission_no', admissionNo)
      .maybeSingle();

    if (studentError) throw new Error(`Could not verify student fee details: ${studentError.message}`);
    if (!student) return res.status(404).json({ error: 'Student Admission Number not found.' });

    const amountPaise = amountInPaise(student.pending_fee);
    if (!amountPaise) return res.status(400).json({ error: 'There are no pending fees to pay for this student.' });

    const expiredBefore = new Date(Date.now() - PAYMENT_EXPIRY_MINUTES * 60 * 1000).toISOString();
    const { error: expireError } = await db
      .from('fee_transactions')
      .update({ status: 'EXPIRED' })
      .eq('admission_no', admissionNo)
      .eq('status', 'PENDING')
      .lt('created_at', expiredBefore);
    if (expireError) throw new Error(`Could not reconcile an earlier checkout: ${expireError.message}`);

    const { data: activeOrders, error: activeError } = await db
      .from('fee_transactions')
      .select('receipt_no')
      .eq('admission_no', admissionNo)
      .eq('status', 'PENDING')
      .gte('created_at', expiredBefore)
      .limit(1);
    if (activeError) throw new Error(`Could not check for an existing checkout: ${activeError.message}`);
    if (activeOrders.length) {
      return res.status(409).json({ error: 'A payment is already in progress for this student. Finish that checkout or try again after 30 minutes.' });
    }

    const receiptNo = `HMS-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const gatewayOrder = await createGatewayOrder(provider, student, receiptNo, amountPaise, credentials);
    const { error: insertError } = await db.from('fee_transactions').insert({
      receipt_no: receiptNo,
      admission_no: student.admission_no,
      amount_paid: amountPaise / 100,
      payment_mode: provider,
      gateway_order_id: gatewayOrder.orderId,
      status: 'PENDING'
    });

    if (insertError) throw new Error(`Could not save the pending checkout in the school ledger: ${insertError.message}`);
    res.json({
      provider,
      environment: credentials.environment,
      orderId: gatewayOrder.orderId,
      amount: amountPaise,
      currency: 'INR',
      ...gatewayOrder.checkout
    });
  } catch (error) {
    console.error(`Could not create ${provider} payment order:`, error);
    const status = error.status === 401 || error.status === 403 ? 502 : 503;
    res.status(status).json({ error: error.message || 'Could not start checkout. Please try again.' });
  }
});

app.post('/api/payments/razorpay/verify', async (req, res) => {
  const db = paymentAdmin(res);
  if (!db) return;

  try {
    const credentials = providerCredentials('razorpay');
    const transaction = await getPendingTransaction(db, 'razorpay', req.body.razorpay_order_id);
    const paymentId = await verifyRazorpayPayment(transaction, req.body, credentials);
    res.json(await recordConfirmedPayment(db, transaction, 'razorpay', paymentId));
  } catch (error) {
    console.error('Could not verify Razorpay payment:', error);
    res.status(error.message === 'Payment order was not found.' ? 404 : 400)
      .json({ error: error.message || 'Could not verify payment. Please contact the school office before retrying.' });
  }
});

app.post('/api/payments/cashfree/verify', async (req, res) => {
  const db = paymentAdmin(res);
  if (!db) return;

  try {
    const credentials = providerCredentials('cashfree');
    const transaction = await getPendingTransaction(db, 'cashfree', req.body.order_id);
    const paymentId = await verifyCashfreePayment(transaction, req.body, credentials);
    res.json(await recordConfirmedPayment(db, transaction, 'cashfree', paymentId));
  } catch (error) {
    console.error('Could not verify Cashfree payment:', error);
    res.status(error.message === 'Payment order was not found.' ? 404 : 400)
      .json({ error: error.message || 'Could not verify payment. Please contact the school office before retrying.' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Happy Model School running on http://localhost:${PORT}`));
