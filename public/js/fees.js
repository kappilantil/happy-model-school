let currentStudent = null;

const lookupForm = document.getElementById('lookupForm');
const errorEl = document.getElementById('errorMsg');
const cardEl = document.getElementById('studentCard');
const payButton = document.getElementById('payNowBtn');
const paymentStatus = document.getElementById('paymentStatus');
const donationForm = document.getElementById('donationForm');
const donationButton = document.getElementById('donateNowBtn');
const donationStatus = document.getElementById('donationStatus');
const anonymousToggle = document.getElementById('anonymousDonation');
const donorContactFields = document.getElementById('donorContactFields');
const anonymousGatewayNote = document.getElementById('anonymousGatewayNote');

async function responseJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function showStatus(element, message) {
  element.textContent = message;
  element.style.display = message ? 'block' : 'none';
}

function showFeeReceipt(receipt) {
  document.getElementById('payActions').style.display = 'none';
  document.getElementById('stTotal').textContent = '₹0 (PAID)';
  document.getElementById('recNo').textContent = receipt.receipt_no;
  document.getElementById('recAmt').textContent = `₹${receipt.amount_paid}`;
  document.getElementById('recGateway').textContent =
    receipt.payment_mode === 'cashfree' ? 'Cashfree Payments' : 'Razorpay';
  document.getElementById('downloadFeeReceipt').href = receipt.download_url;
  document.getElementById('receiptCard').style.display = 'block';
}

function showDonationReceipt(receipt) {
  donationForm.style.display = 'none';
  document.getElementById('donationRecNo').textContent = receipt.receipt_no;
  document.getElementById('donationRecAmt').textContent = `₹${receipt.amount_paid}`;
  document.getElementById('donationRecGateway').textContent =
    receipt.payment_mode === 'cashfree' ? 'Cashfree Payments' : 'Razorpay';
  document.getElementById('donationReceipt').style.display = 'block';
}

function setPaymentMode(mode) {
  const isFee = mode === 'fee';
  const isDonation = mode === 'donation';
  const hasMode = isFee || isDonation;
  const feeTab = document.getElementById('feeTab');
  const donationTab = document.getElementById('donationTab');
  feeTab.setAttribute('aria-pressed', String(isFee));
  donationTab.setAttribute('aria-pressed', String(isDonation));
  document.getElementById('paymentGatewayPicker').hidden = !hasMode;
  document.getElementById('feeMode').hidden = !isFee;
  document.getElementById('donationMode').hidden = !isDonation;
  if (window.gsap && hasMode) {
    window.gsap.from(isDonation ? document.getElementById('donationMode') : document.getElementById('feeMode'), {
      y: 12,
      opacity: 0,
      duration: 0.3,
      ease: 'power2.out'
    });
  }
}

function updateAnonymousDonation() {
  const isAnonymous = anonymousToggle.checked;
  donorContactFields.disabled = isAnonymous;
  donorContactFields.setAttribute('aria-disabled', String(isAnonymous));
  donorContactFields.classList.toggle('is-anonymous', isAnonymous);

  donorContactFields.querySelectorAll('input').forEach((input) => {
    input.required = !isAnonymous;
    if (isAnonymous) input.value = '';
  });

  const isCashfree = document.querySelector('input[name="paymentGateway"]:checked').value === 'cashfree';
  anonymousGatewayNote.hidden = !(isAnonymous && isCashfree);
}

async function verifyPayment(provider, details, mode = 'fee') {
  const isDonation = mode === 'donation';
  const statusEl = isDonation ? donationStatus : paymentStatus;
  const submitButton = isDonation ? donationButton : payButton;
  showStatus(statusEl, 'Confirming payment with the gateway…');

  try {
    const endpoint = isDonation
      ? `/api/donations/${provider}/verify`
      : `/api/payments/${provider}/verify`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(details)
    });
    const result = await responseJson(response);

    if (!response.ok || !result.success) {
      throw new Error(result.error || 'Payment is not confirmed yet. Please wait a moment and try again.');
    }

    showStatus(statusEl, '');
    if (isDonation) showDonationReceipt(result.receipt);
    else showFeeReceipt(result.receipt);
  } catch (error) {
    showStatus(statusEl, error.message || 'Could not confirm payment. Please contact the school office before trying again.');
    submitButton.disabled = false;
  }
}

async function openCheckout(provider, order, mode, prefill = {}) {
  if (provider === 'razorpay') {
    if (!window.Razorpay) {
      throw new Error('Razorpay checkout could not be loaded. Check your connection and try again.');
    }

    const submitButton = mode === 'donation' ? donationButton : payButton;
    const checkout = new window.Razorpay({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency,
      name: 'Happy Model School',
      description: mode === 'donation' ? 'Donation to Happy Model School' : 'School fee payment',
      order_id: order.orderId,
      prefill,
      theme: { color: '#2878D0' },
      handler: (result) => verifyPayment(provider, result, mode),
      modal: {
        ondismiss: () => {
          submitButton.disabled = false;
          showStatus(
            mode === 'donation' ? donationStatus : paymentStatus,
            'Checkout closed. If you completed payment, please wait for confirmation before trying again.'
          );
        }
      }
    });
    checkout.on('payment.failed', (event) => {
      submitButton.disabled = false;
      showStatus(
        mode === 'donation' ? donationStatus : paymentStatus,
        event.error.description || 'The payment did not complete. You can try again.'
      );
    });
    checkout.open();
    return;
  }

  if (!window.Cashfree) {
    throw new Error('Cashfree checkout could not be loaded. Check your connection and try again.');
  }
  const cashfree = window.Cashfree({ mode: order.environment });
  await cashfree.checkout({
    paymentSessionId: order.paymentSessionId,
    redirectTarget: '_self'
  });
}

document.getElementById('feeTab').addEventListener('click', () => setPaymentMode('fee'));
document.getElementById('donationTab').addEventListener('click', () => setPaymentMode('donation'));

anonymousToggle.addEventListener('change', updateAnonymousDonation);
document.querySelectorAll('input[name="paymentGateway"]').forEach((input) => {
  input.addEventListener('change', updateAnonymousDonation);
});
updateAnonymousDonation();

document.querySelectorAll('[data-donation-amount]').forEach((button) => {
  button.addEventListener('click', () => {
    document.getElementById('donationAmount').value = button.dataset.donationAmount;
  });
});

lookupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const admissionNo = document.getElementById('admissionInput').value.trim();
  const lookupButton = lookupForm.querySelector('button');
  errorEl.style.display = 'none';
  cardEl.style.display = 'none';
  document.getElementById('receiptCard').style.display = 'none';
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
    showStatus(paymentStatus, 'Please accept the Terms & Conditions, Privacy Policy, and Refund Policy before proceeding.');
    return;
  }

  const provider = document.querySelector('input[name="paymentGateway"]:checked').value;
  payButton.disabled = true;
  showStatus(paymentStatus, 'Preparing secure checkout…');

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
    showStatus(paymentStatus, '');
    await openCheckout(provider, order, 'fee', { name: currentStudent.student_name });
  } catch (error) {
    payButton.disabled = false;
    showStatus(paymentStatus, error.message || 'Could not start checkout. Please try again.');
  }
});

donationForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!document.getElementById('donationPolicyAgree').checked) {
    showStatus(donationStatus, 'Please accept the Terms & Conditions, Privacy Policy, and Refund Policy before proceeding.');
    return;
  }

  const provider = document.querySelector('input[name="paymentGateway"]:checked').value;
  const isAnonymous = anonymousToggle.checked;
  if (isAnonymous && provider === 'cashfree') {
    showStatus(donationStatus, 'Cashfree requires a phone number for checkout. Choose Razorpay to keep this donation anonymous.');
    return;
  }

  donationButton.disabled = true;
  showStatus(donationStatus, 'Preparing secure donation checkout…');
  const donorName = document.getElementById('donorName').value.trim();
  const donorPhone = document.getElementById('donorPhone').value.trim();
  const donorEmail = document.getElementById('donorEmail').value.trim();

  try {
    const response = await fetch(`/api/donations/${provider}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: Number(document.getElementById('donationAmount').value),
        is_anonymous: isAnonymous,
        donor_name: isAnonymous ? null : donorName,
        donor_phone: isAnonymous ? null : donorPhone,
        donor_email: isAnonymous ? null : donorEmail,
        message: document.getElementById('donationMessage').value.trim() || null,
        policy_agreed: true
      })
    });
    const order = await responseJson(response);
    if (!response.ok) throw new Error(order.error || 'Could not start donation checkout.');
    showStatus(donationStatus, '');

    const prefill = isAnonymous
      ? {}
      : { name: donorName, contact: donorPhone, email: donorEmail };
    await openCheckout(provider, order, 'donation', prefill);
  } catch (error) {
    donationButton.disabled = false;
    showStatus(donationStatus, error.message || 'Could not start donation checkout. Please try again.');
  }
});

const returnUrl = new URL(window.location.href);
const returnedOrderId = returnUrl.searchParams.get('order_id');
const returnedProvider = returnUrl.searchParams.get('payment');
const returnedMode = returnUrl.searchParams.get('purpose') === 'donation' ? 'donation' : 'fee';
if (returnedProvider === 'cashfree' && returnedOrderId) {
  setPaymentMode(returnedMode);
  returnUrl.searchParams.delete('payment');
  returnUrl.searchParams.delete('purpose');
  returnUrl.searchParams.delete('order_id');
  window.history.replaceState({}, '', `${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}`);
  verifyPayment('cashfree', { order_id: returnedOrderId }, returnedMode);
}
