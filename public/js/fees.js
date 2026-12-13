let currentStudent = null;

const lookupForm = document.getElementById('lookupForm');
const errorEl = document.getElementById('errorMsg');
const cardEl = document.getElementById('studentCard');
const payButton = document.getElementById('payNowBtn');
const paymentStatus = document.getElementById('paymentStatus');

async function responseJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function showPaymentStatus(message) {
  paymentStatus.textContent = message;
  paymentStatus.style.display = message ? 'block' : 'none';
}

function showReceipt(receipt) {
  document.getElementById('payActions').style.display = 'none';
  document.getElementById('stTotal').textContent = '₹0 (PAID)';
  document.getElementById('recNo').textContent = receipt.receipt_no;
  document.getElementById('recAmt').textContent = `₹${receipt.amount_paid}`;
  document.getElementById('recGateway').textContent =
    receipt.payment_mode === 'cashfree' ? 'Cashfree Payments' : 'Razorpay';
  document.getElementById('receiptCard').style.display = 'block';
}

async function verifyPayment(provider, details) {
  showPaymentStatus('Confirming payment with the gateway…');

  try {
    const response = await fetch(`/api/payments/${provider}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(details)
    });
    const result = await responseJson(response);

    if (!response.ok || !result.success) {
      throw new Error(result.error || 'Payment is not confirmed yet. Please wait a moment and try again.');
    }

    showPaymentStatus('');
    showReceipt(result.receipt);
  } catch (error) {
    showPaymentStatus(error.message || 'Could not confirm payment. Please contact the school office before trying again.');
    payButton.disabled = false;
  }
}

lookupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const admissionNo = document.getElementById('admissionInput').value.trim();
  const lookupButton = lookupForm.querySelector('button');
  errorEl.style.display = 'none';
  cardEl.style.display = 'none';
  lookupButton.disabled = true;

  try {
    const response = await fetch(`/api/fees/${encodeURIComponent(admissionNo)}`);
    const data = await responseJson(response);
    if (!response.ok) throw new Error(data.error || 'Could not verify this admission number.');

    currentStudent = data;
    document.getElementById('stName').textContent = data.student_name;
    document.getElementById('stClass').textContent = data.class_name;
    document.getElementById('stParent').textContent = data.parent_name;
    document.getElementById('stTotal').textContent = `₹${data.pending_fee}`;

    const breakdownList = document.getElementById('breakdownList');
    breakdownList.replaceChildren();
    Object.entries(data.fee_breakdown || {}).forEach(([label, amount]) => {
      const row = document.createElement('div');
      row.className = 'row-between';
      const name = document.createElement('span');
      const value = document.createElement('span');
      name.textContent = label;
      value.textContent = `₹${amount}`;
      row.append(name, value);
      breakdownList.appendChild(row);
    });

    document.getElementById('payActions').style.display =
      Number(data.pending_fee) > 0 ? 'block' : 'none';
    cardEl.style.display = 'block';
    if (window.gsap) window.gsap.from(cardEl, { y: 18, opacity: 0, duration: 0.4 });
  } catch (error) {
    errorEl.textContent = error.message || 'Could not reach the fee portal. Please try again.';
    errorEl.style.display = 'block';
  } finally {
    lookupButton.disabled = false;
  }
});

payButton.addEventListener('click', async () => {
  if (!currentStudent) return;
  if (!document.getElementById('policyAgree').checked) {
    showPaymentStatus('Please accept the Terms & Conditions, Privacy Policy, and Refund Policy before proceeding.');
    return;
  }

  const provider = document.querySelector('input[name="paymentGateway"]:checked').value;
  payButton.disabled = true;
  showPaymentStatus('Preparing secure checkout…');

  try {
    const response = await fetch(`/api/payments/${provider}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        admission_no: currentStudent.admission_no,
        policy_agreed: true
      })
    });
    const order = await responseJson(response);
    if (!response.ok) throw new Error(order.error || 'Could not start secure checkout.');
    showPaymentStatus('');

    if (provider === 'razorpay') {
      if (!window.Razorpay) throw new Error('Razorpay checkout could not be loaded. Check your connection and try again.');
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'Happy Model School',
        description: 'School fee payment',
        order_id: order.orderId,
        prefill: { name: currentStudent.student_name },
        theme: { color: '#2878D0' },
        handler: (result) => verifyPayment('razorpay', result),
        modal: {
          ondismiss: () => {
            payButton.disabled = false;
            showPaymentStatus('Checkout closed. If you completed payment, please wait for confirmation before trying again.');
          }
        }
      });
      checkout.on('payment.failed', (event) => {
        payButton.disabled = false;
        showPaymentStatus(event.error.description || 'The payment did not complete. You can try again.');
      });
      checkout.open();
      return;
    }

    if (!window.Cashfree) throw new Error('Cashfree checkout could not be loaded. Check your connection and try again.');
    const cashfree = window.Cashfree({ mode: order.environment });
    await cashfree.checkout({
      paymentSessionId: order.paymentSessionId,
      redirectTarget: '_self'
    });
  } catch (error) {
    payButton.disabled = false;
    showPaymentStatus(error.message || 'Could not start checkout. Please try again.');
  }
});

const returnUrl = new URL(window.location.href);
const returnedOrderId = returnUrl.searchParams.get('order_id');
if (returnUrl.searchParams.get('payment') === 'cashfree' && returnedOrderId) {
  returnUrl.searchParams.delete('payment');
  returnUrl.searchParams.delete('order_id');
  window.history.replaceState({}, '', `${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}`);
  verifyPayment('cashfree', { order_id: returnedOrderId });
}
