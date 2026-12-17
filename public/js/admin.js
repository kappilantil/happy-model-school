const adminRequestHeaders = { 'X-Admin-Request': '1' };
const loginPanel = document.getElementById('loginPanel');
const dashboardPanel = document.getElementById('dashboardPanel');
const loginForm = document.getElementById('loginForm');
const importForm = document.getElementById('importForm');
const studentForm = document.getElementById('studentForm');
const siteManagementPanel = document.getElementById('siteManagementPanel');
const feeManagementPanel = document.getElementById('feeManagementPanel');
const sitePageSelect = document.getElementById('sitePageSelect');
const pageSize = 25;
let currentPage = 1;
let siteManagementData = null;
let siteTextDirty = false;

function setAdminStatus(element, message, kind = '') {
  element.textContent = message;
  element.dataset.kind = kind;
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function formatINR(amount) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2
  }).format(Number(amount) || 0);
}

function showDashboard(email) {
  loginPanel.hidden = true;
  dashboardPanel.hidden = false;
  document.getElementById('signedInEmail').textContent = email;
  loadStudents(1);
}

function setAdminMode(mode) {
  const isSite = mode === 'site';
  siteManagementPanel.hidden = !isSite;
  feeManagementPanel.hidden = isSite;
  document.getElementById('siteManagementTab').setAttribute('aria-selected', String(isSite));
  document.getElementById('feeManagementTab').setAttribute('aria-selected', String(!isSite));
  if (isSite && !siteManagementData) loadSiteManagement();
}

function renderSitePage() {
  if (!siteManagementData) return;
  const page = sitePageSelect.value;
  const fieldContainer = document.getElementById('siteTextFields');
  fieldContainer.replaceChildren();
  const textFields = siteManagementData.fields.filter((field) => field.page === page);
  textFields.forEach((field) => {
    const wrapper = document.createElement('div');
    wrapper.className = `admin-site-field${field.multiline ? ' admin-site-field--wide' : ''}`;
    const label = document.createElement('label');
    const id = `site-field-${field.key.replace(/[^a-z0-9-]/gi, '-')}`;
    label.htmlFor = id;
    label.textContent = field.label;
    const input = document.createElement(field.multiline ? 'textarea' : 'input');
    if (!field.multiline) input.type = 'text';
    input.id = id;
    input.maxLength = field.maxLength;
    input.value = siteManagementData.content[field.key] || '';
    input.dataset.siteContentInput = field.key;
    input.addEventListener('input', () => { siteTextDirty = true; });
    wrapper.append(label, input);
    fieldContainer.appendChild(wrapper);
  });

  const imageGrid = document.getElementById('siteImageGrid');
  imageGrid.replaceChildren();
  siteManagementData.images.filter((image) => image.page === page).forEach((image) => {
    const current = siteManagementData.currentImages[image.key];
    const card = document.createElement('article');
    card.className = 'admin-site-image-card';
    const title = document.createElement('h4');
    title.textContent = image.label;
    const preview = document.createElement('img');
    preview.src = current.url;
    preview.alt = current.alt;
    preview.loading = 'lazy';
    const fileLabel = document.createElement('label');
    const fileInputId = `site-image-file-${image.key.replace(/[^a-z0-9-]/gi, '-')}`;
    fileLabel.htmlFor = fileInputId;
    fileLabel.textContent = 'Choose photo';
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.id = fileInputId;
    fileInput.accept = 'image/jpeg,image/png,image/webp';
    const altLabel = document.createElement('label');
    const altId = `site-image-alt-${image.key.replace(/[^a-z0-9-]/gi, '-')}`;
    altLabel.htmlFor = altId;
    altLabel.textContent = 'Photo description';
    const altInput = document.createElement('input');
    altInput.id = altId;
    altInput.type = 'text';
    altInput.maxLength = 200;
    altInput.value = current.alt || '';
    altInput.placeholder = 'Describe the photo for accessibility';
    const actions = document.createElement('div');
    actions.className = 'admin-site-image-actions';
    const uploadButton = document.createElement('button');
    uploadButton.type = 'button';
    uploadButton.className = 'btn-primary';
    uploadButton.textContent = 'Upload photo';
    const resetButton = document.createElement('button');
    resetButton.type = 'button';
    resetButton.className = 'btn-outline';
    resetButton.textContent = 'Restore default';
    const status = document.createElement('p');
    status.className = 'admin-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    uploadButton.addEventListener('click', () => uploadSiteImage(image, fileInput, altInput, preview, status, uploadButton, resetButton));
    resetButton.addEventListener('click', () => resetSiteImage(image, preview, altInput, status, uploadButton, resetButton));
    actions.append(uploadButton, resetButton);
    card.append(title, preview, fileLabel, fileInput, altLabel, altInput, actions, status);
    imageGrid.appendChild(card);
  });
  siteTextDirty = false;
}

async function loadSiteManagement() {
  const status = document.getElementById('siteManagementStatus');
  setAdminStatus(status, 'Loading site content…');
  try {
    const response = await fetch('/api/admin/site-content', { cache: 'no-store' });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || 'Could not load site content.');
    siteManagementData = result;
    const pages = [...new Set([...result.fields, ...result.images].map((item) => item.page))];
    sitePageSelect.replaceChildren(...pages.map((page) => {
      const option = document.createElement('option');
      option.value = page;
      option.textContent = page;
      return option;
    }));
    renderSitePage();
    setAdminStatus(status, '');
  } catch (error) {
    setAdminStatus(status, error.message || 'Could not load site content.', 'error');
  }
}

async function uploadSiteImage(image, fileInput, altInput, preview, status, uploadButton, resetButton) {
  const file = fileInput.files[0];
  if (!file) {
    setAdminStatus(status, 'Choose an image file first.', 'error');
    return;
  }
  uploadButton.disabled = true;
  resetButton.disabled = true;
  setAdminStatus(status, 'Uploading photo…');
  try {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('alt', altInput.value);
    const response = await fetch(`/api/admin/site-media/${encodeURIComponent(image.key)}`, {
      method: 'POST',
      headers: adminRequestHeaders,
      body: formData
    });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || 'Could not upload this photo.');
    siteManagementData.currentImages[image.key] = result.image;
    preview.src = result.image.url;
    preview.alt = result.image.alt;
    fileInput.value = '';
    const message = result.warning || 'Photo uploaded and published.';
    setAdminStatus(status, message, result.warning ? 'error' : 'success');
  } catch (error) {
    setAdminStatus(status, error.message || 'Could not upload this photo.', 'error');
  } finally {
    uploadButton.disabled = false;
    resetButton.disabled = false;
  }
}

async function resetSiteImage(image, preview, altInput, status, uploadButton, resetButton) {
  if (!window.confirm(`Restore the original ${image.label.toLowerCase()} photo?`)) return;
  uploadButton.disabled = true;
  resetButton.disabled = true;
  setAdminStatus(status, 'Restoring default photo…');
  try {
    const response = await fetch(`/api/admin/site-media/${encodeURIComponent(image.key)}`, {
      method: 'DELETE',
      headers: adminRequestHeaders
    });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || 'Could not restore the default photo.');
    siteManagementData.currentImages[image.key] = result.image;
    preview.src = result.image.url;
    preview.alt = result.image.alt;
    altInput.value = result.image.alt;
    const message = result.warning || 'Original photo restored.';
    setAdminStatus(status, message, result.warning ? 'error' : 'success');
  } catch (error) {
    setAdminStatus(status, error.message || 'Could not restore the default photo.', 'error');
  } finally {
    uploadButton.disabled = false;
    resetButton.disabled = false;
  }
}

function currentMonth() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function createCell(text) {
  const cell = document.createElement('td');
  cell.textContent = text;
  return cell;
}

function createFeeHistory(charges) {
  const details = document.createElement('details');
  details.className = 'admin-month-history';
  const summary = document.createElement('summary');
  summary.textContent = `${charges.length} month${charges.length === 1 ? '' : 's'}`;
  details.appendChild(summary);

  if (!charges.length) {
    const empty = document.createElement('p');
    empty.textContent = 'No monthly charges recorded.';
    details.appendChild(empty);
    return details;
  }

  const list = document.createElement('div');
  list.className = 'admin-charge-list';
  charges.forEach((charge) => {
    const item = document.createElement('div');
    item.className = 'admin-charge-item';
    const label = document.createElement('strong');
    label.textContent = charge.period === 'opening' ? 'Opening balance' : charge.period;
    const description = document.createElement('span');
    description.textContent = charge.description;
    const amounts = document.createElement('span');
    amounts.textContent = `Charged ${formatINR(charge.amount)} · Paid ${formatINR(charge.paid_amount)} · Due ${formatINR(charge.balance)}`;
    const state = document.createElement('span');
    state.className = charge.balance > 0 ? 'admin-charge-due' : 'admin-charge-paid';
    state.textContent = charge.balance > 0 ? 'Outstanding' : 'Paid';
    item.append(label, description, amounts, state);
    list.appendChild(item);
  });
  details.appendChild(list);
  return details;
}

async function deleteStudent(student) {
  const confirmed = window.confirm(
    `Delete ${student.student_name} (${student.admission_no}) and their unpaid monthly fee records? Students with payment history cannot be deleted.`
  );
  if (!confirmed) return;

  const status = document.getElementById('studentListStatus');
  setAdminStatus(status, 'Deleting student record…');
  try {
    const response = await fetch(`/api/admin/students/${encodeURIComponent(student.admission_no)}`, {
      method: 'DELETE',
      headers: adminRequestHeaders
    });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || 'Could not delete this student.');
    setAdminStatus(status, `Deleted ${student.admission_no}.`, 'success');
    await loadStudents(currentPage);
  } catch (error) {
    setAdminStatus(status, error.message || 'Could not delete this student.', 'error');
  }
}

function renderStudents(students) {
  const body = document.getElementById('studentTableBody');
  body.replaceChildren();

  if (!students.length) {
    const row = document.createElement('tr');
    const cell = createCell('No student records found.');
    cell.colSpan = 7;
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }

  students.forEach((student) => {
    const row = document.createElement('tr');
    row.append(
      createCell(student.admission_no),
      createCell(student.student_name),
      createCell(student.class_name),
      createCell(`${student.parent_name} · ${student.phone}`),
      createCell(formatINR(student.pending_fee))
    );
    const historyCell = document.createElement('td');
    historyCell.appendChild(createFeeHistory(student.charges || []));
    row.appendChild(historyCell);

    const actionCell = document.createElement('td');
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'btn-outline admin-delete-button';
    deleteButton.textContent = 'Delete';
    deleteButton.setAttribute('aria-label', `Delete ${student.student_name}, admission ${student.admission_no}`);
    deleteButton.addEventListener('click', () => deleteStudent(student));
    actionCell.appendChild(deleteButton);
    row.appendChild(actionCell);
    body.appendChild(row);
  });
}

async function loadStudents(page = 1) {
  currentPage = page;
  const status = document.getElementById('studentListStatus');
  const search = document.getElementById('studentSearch').value.trim();
  setAdminStatus(status, 'Loading student records…');

  try {
    const params = new URLSearchParams({ page: String(currentPage) });
    if (search) params.set('search', search);
    const response = await fetch(`/api/admin/students?${params}`, { cache: 'no-store' });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || 'Could not load student records.');
    if (currentPage > 1 && (currentPage - 1) * pageSize >= result.count) {
      return loadStudents(currentPage - 1);
    }
    renderStudents(result.students || []);
    document.getElementById('recordCount').textContent =
      `${result.count} student record${result.count === 1 ? '' : 's'}`;
    document.getElementById('studentPageLabel').textContent =
      `Page ${result.page} of ${Math.max(1, Math.ceil(result.count / pageSize))}`;
    document.getElementById('previousPageButton').disabled = result.page <= 1;
    document.getElementById('nextPageButton').disabled = result.page * pageSize >= result.count;
    setAdminStatus(status, '');
  } catch (error) {
    renderStudents([]);
    setAdminStatus(status, error.message || 'Could not load student records.', 'error');
  }
}

async function checkSession() {
  try {
    const response = await fetch('/api/admin/session', { cache: 'no-store' });
    const result = await readJson(response);
    if (response.ok && result.authenticated) showDashboard(result.email);
    else if (response.status !== 401 && result.error) {
      setAdminStatus(document.getElementById('loginStatus'), result.error, 'error');
    }
  } catch {
    setAdminStatus(document.getElementById('loginStatus'), 'Could not connect to the admin service.', 'error');
  }
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = document.getElementById('loginButton');
  const status = document.getElementById('loginStatus');
  button.disabled = true;
  setAdminStatus(status, 'Signing in…');

  try {
    const response = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { ...adminRequestHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: document.getElementById('adminEmail').value,
        password: document.getElementById('adminPassword').value
      })
    });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || 'Could not sign in.');
    loginForm.reset();
    setAdminStatus(status, '');
    showDashboard(result.email);
  } catch (error) {
    setAdminStatus(status, error.message || 'Could not sign in.', 'error');
  } finally {
    button.disabled = false;
  }
});

document.getElementById('logoutButton').addEventListener('click', async () => {
  const button = document.getElementById('logoutButton');
  button.disabled = true;
  try {
    const response = await fetch('/api/admin/logout', { method: 'POST', headers: adminRequestHeaders });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || 'Could not sign out.');
    dashboardPanel.hidden = true;
    loginPanel.hidden = false;
  } catch (error) {
    setAdminStatus(document.getElementById('importStatus'), error.message || 'Could not sign out.', 'error');
  } finally {
    button.disabled = false;
  }
});

document.getElementById('siteManagementTab').addEventListener('click', () => setAdminMode('site'));
document.getElementById('feeManagementTab').addEventListener('click', () => setAdminMode('fee'));

sitePageSelect.addEventListener('change', () => {
  if (siteTextDirty && !window.confirm('Discard unsaved text changes on this page?')) {
    sitePageSelect.value = siteManagementData.fields.find((field) =>
      document.querySelector(`[data-site-content-input="${field.key}"]`)
    )?.page || sitePageSelect.options[0]?.value;
    return;
  }
  renderSitePage();
});

document.getElementById('siteContentForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = document.getElementById('saveSiteContentButton');
  const status = document.getElementById('siteManagementStatus');
  const content = Object.fromEntries([...document.querySelectorAll('[data-site-content-input]')]
    .map((input) => [input.dataset.siteContentInput, input.value]));
  button.disabled = true;
  setAdminStatus(status, 'Saving page text…');
  try {
    const response = await fetch('/api/admin/site-content', {
      method: 'PUT',
      headers: { ...adminRequestHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content })
    });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || 'Could not save page text.');
    Object.assign(siteManagementData.content, content);
    siteTextDirty = false;
    setAdminStatus(status, `${result.saved} text field${result.saved === 1 ? '' : 's'} saved and published.`, 'success');
  } catch (error) {
    setAdminStatus(status, error.message || 'Could not save page text.', 'error');
  } finally {
    button.disabled = false;
  }
});

document.getElementById('studentSearchForm').addEventListener('submit', (event) => {
  event.preventDefault();
  loadStudents(1);
});

document.getElementById('previousPageButton').addEventListener('click', () => {
  if (currentPage > 1) loadStudents(currentPage - 1);
});

document.getElementById('nextPageButton').addEventListener('click', () => {
  loadStudents(currentPage + 1);
});

document.getElementById('recordPeriod').value = currentMonth();
studentForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = document.getElementById('saveStudentButton');
  const status = document.getElementById('studentFormStatus');
  button.disabled = true;
  setAdminStatus(status, 'Saving monthly fee…');

  try {
    const formData = new FormData(studentForm);
    const record = Object.fromEntries(formData.entries());
    record.monthly_fee = Number(record.monthly_fee);
    const response = await fetch('/api/admin/students', {
      method: 'POST',
      headers: { ...adminRequestHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(record)
    });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || 'Could not save this monthly fee.');
    const message = result.chargesChanged
      ? 'Student and monthly fee saved.'
      : 'Student details saved. This month’s fee was already recorded, so no duplicate charge was added.';
    setAdminStatus(status, message, 'success');
    studentForm.reset();
    document.getElementById('recordPeriod').value = currentMonth();
    await loadStudents(1);
  } catch (error) {
    setAdminStatus(status, error.message || 'Could not save this monthly fee.', 'error');
  } finally {
    button.disabled = false;
  }
});

importForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = document.getElementById('importButton');
  const status = document.getElementById('importStatus');
  const file = document.getElementById('studentWorkbook').files[0];
  if (!file) return;

  button.disabled = true;
  setAdminStatus(status, 'Validating and importing monthly fee records…');
  try {
    const response = await fetch('/api/admin/students/import', {
      method: 'POST',
      headers: adminRequestHeaders,
      body: new FormData(importForm)
    });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || 'Could not import fee records.');
    setAdminStatus(
      status,
      `Imported ${result.imported} student-month record${result.imported === 1 ? '' : 's'}; ${result.chargesChanged} monthly charge${result.chargesChanged === 1 ? '' : 's'} added or updated.`,
      'success'
    );
    importForm.reset();
    await loadStudents(1);
  } catch (error) {
    setAdminStatus(status, error.message || 'Could not import fee records.', 'error');
  } finally {
    button.disabled = false;
  }
});

checkSession();
