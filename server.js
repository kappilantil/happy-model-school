require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
const { readSheet } = require('read-excel-file/node');
const PDFDocument = require('pdfkit');
const multer = require('multer');

const app = express();
app.use(express.json());

const paymentDb = process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  : null;

const PAYMENT_EXPIRY_MINUTES = 30;
const ADMIN_SESSION_COOKIE = 'hms_admin_session';
const ADMIN_SESSION_MAX_AGE = 8 * 60 * 60 * 1000;
const MAX_IMPORT_ROWS = 5000;
const SITE_MEDIA_BUCKET = 'site-media';
const revokedAdminSessions = new Map();
const adminUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 }
});
const siteMediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 }
});
const SITE_TEXT_FIELDS = [
  { key: 'home.hero_eyebrow', page: 'Home', label: 'Hero eyebrow', defaultValue: 'Est. 1987 • K–12 co-educational school', maxLength: 120 },
  { key: 'home.hero_title', page: 'Home', label: 'Hero heading', defaultValue: 'Quality education, accessible to every rural child.', maxLength: 180 },
  { key: 'home.hero_intro', page: 'Home', label: 'Hero introduction', defaultValue: 'For nearly four decades, Happy Model School has widened educational opportunity across Sonipat’s rural belt through disciplined academics, character formation, and holistic development. सा विद्या या विमुक्तये।', maxLength: 700, multiline: true },
  { key: 'home.hero_caption', page: 'Home', label: 'Hero image caption', defaultValue: 'A place to learn, grow, and belong — Anandpur-Jharoth, Sonipat', maxLength: 180 },
  { key: 'home.mission_title', page: 'Home', label: 'Mission heading', defaultValue: '“To make quality education accessible.”', maxLength: 180 },
  { key: 'home.mission_intro', page: 'Home', label: 'Mission description', defaultValue: '“The strongest way to uplift the last is not to start with the last, but to create a chain of impact that eventually reaches everyone.”', maxLength: 500, multiline: true },
  { key: 'home.approach_title', page: 'Home', label: 'Learning section heading', defaultValue: 'Our Approach to Holistic Learning', maxLength: 180 },
  { key: 'home.story_title', page: 'Home', label: 'School life heading', defaultValue: 'A place to learn, grow, and find your path.', maxLength: 180 },
  { key: 'home.story_intro', page: 'Home', label: 'School life description', defaultValue: 'From the first classroom to the senior years, students are encouraged to ask questions, build confidence, and support one another. Our school brings a caring community and a strong academic foundation together, close to home.', maxLength: 700, multiline: true },
  { key: 'home.card_athletics_title', page: 'Home', label: 'Athletics card heading', defaultValue: 'Basic Athletics & Discipline', maxLength: 120 },
  { key: 'home.card_athletics_body', page: 'Home', label: 'Athletics card description', defaultValue: 'Promoting physical fitness, sportsmanship, and structured self-discipline from early childhood on our campus grounds.', maxLength: 500, multiline: true },
  { key: 'home.card_peers_title', page: 'Home', label: 'Peer learning card heading', defaultValue: 'Collaborative Peer Learning', maxLength: 120 },
  { key: 'home.card_peers_body', page: 'Home', label: 'Peer learning card description', defaultValue: 'Encouraging students to question, discuss, and grow together through guided group problem-solving and inter-house quizzes.', maxLength: 500, multiline: true },
  { key: 'home.card_concepts_title', page: 'Home', label: 'Conceptual learning card heading', defaultValue: 'Conceptual Understanding', maxLength: 120 },
  { key: 'home.card_concepts_body', page: 'Home', label: 'Conceptual learning card description', defaultValue: 'Building strong scientific and mathematical foundations through practical models and comprehension rather than rote memorisation.', maxLength: 500, multiline: true },
  { key: 'home.story_card_title', page: 'Home', label: 'Feature card heading', defaultValue: 'Curiosity belongs in every classroom.', maxLength: 160 },
  { key: 'home.story_card_body', page: 'Home', label: 'Feature card description', defaultValue: 'Practical learning gives students the confidence to explore ideas and understand the world around them.', maxLength: 500, multiline: true },
  { key: 'campus.hero_eyebrow', page: 'Campus & Life', label: 'Hero eyebrow', defaultValue: 'Campus & student life', maxLength: 120 },
  { key: 'campus.hero_title', page: 'Campus & Life', label: 'Hero heading', defaultValue: 'A place to learn, grow, and belong.', maxLength: 180 },
  { key: 'campus.hero_intro', page: 'Campus & Life', label: 'Hero introduction', defaultValue: 'Every day brings new questions, shared discoveries, and moments that help students find their confidence — in the classroom and beyond.', maxLength: 600, multiline: true },
  { key: 'campus.intro_title', page: 'Campus & Life', label: 'Campus introduction heading', defaultValue: 'Room to discover more.', maxLength: 180 },
  { key: 'campus.intro_body', page: 'Campus & Life', label: 'Campus introduction', defaultValue: 'Strong foundations matter. So do teamwork, curiosity, creativity, and a sense of community. Our campus brings these experiences together through hands-on learning, school events, and supportive relationships.', maxLength: 700, multiline: true },
  { key: 'campus.gallery_title', page: 'Campus & Life', label: 'Gallery heading', defaultValue: 'Many ways to find your stride.', maxLength: 180 },
  { key: 'campus.gallery_intro', page: 'Campus & Life', label: 'Gallery introduction', defaultValue: 'A closer look at the people, places, and shared experiences that shape school life.', maxLength: 500, multiline: true },
  { key: 'campus.card_1_title', page: 'Campus & Life', label: 'Gallery card 1 heading', defaultValue: 'Ideas take the stage.', maxLength: 160 },
  { key: 'campus.card_1_body', page: 'Campus & Life', label: 'Gallery card 1 description', defaultValue: 'Quizzes help students think on their feet, work as a team, and share what they know.', maxLength: 500, multiline: true },
  { key: 'campus.card_2_title', page: 'Campus & Life', label: 'Gallery card 2 heading', defaultValue: 'Confidence starts early.', maxLength: 160 },
  { key: 'campus.card_2_body', page: 'Campus & Life', label: 'Gallery card 2 description', defaultValue: 'A welcoming start helps young learners feel ready to explore.', maxLength: 500, multiline: true },
  { key: 'campus.card_3_title', page: 'Campus & Life', label: 'Gallery card 3 heading', defaultValue: 'Skills for a changing world.', maxLength: 160 },
  { key: 'campus.card_3_body', page: 'Campus & Life', label: 'Gallery card 3 description', defaultValue: 'Hands-on computer learning builds practical confidence.', maxLength: 500, multiline: true },
  { key: 'campus.card_4_title', page: 'Campus & Life', label: 'Gallery card 4 heading', defaultValue: 'Growing together.', maxLength: 160 },
  { key: 'campus.card_4_body', page: 'Campus & Life', label: 'Gallery card 4 description', defaultValue: 'School celebrations bring students together through shared pride and participation.', maxLength: 500, multiline: true },
  { key: 'campus.card_5_title', page: 'Campus & Life', label: 'Gallery card 5 heading', defaultValue: 'Questions are welcome here.', maxLength: 160 },
  { key: 'campus.card_5_body', page: 'Campus & Life', label: 'Gallery card 5 description', defaultValue: 'Encouraging discussion makes space for every learner to take part.', maxLength: 500, multiline: true },
  { key: 'campus.card_6_title', page: 'Campus & Life', label: 'Gallery card 6 heading', defaultValue: 'People make the difference.', maxLength: 160 },
  { key: 'campus.card_6_body', page: 'Campus & Life', label: 'Gallery card 6 description', defaultValue: 'Dedicated educators and staff help create a caring, encouraging place to learn.', maxLength: 500, multiline: true },
  { key: 'campus.invite_title', page: 'Campus & Life', label: 'Closing heading', defaultValue: 'Get to know our school community.', maxLength: 180 },
  { key: 'campus.invite_body', page: 'Campus & Life', label: 'Closing description', defaultValue: 'For admissions or general enquiries, our team will be glad to help you take the next step.', maxLength: 500, multiline: true },
  { key: 'csr.hero_eyebrow', page: 'CSR', label: 'Hero eyebrow', defaultValue: 'Corporate Social Responsibility Initiative', maxLength: 120 },
  { key: 'csr.hero_title', page: 'CSR', label: 'Hero heading', defaultValue: 'Campus Infrastructure Modernisation & All-Weather Learning Spaces', maxLength: 220 },
  { key: 'csr.hero_intro', page: 'CSR', label: 'Hero introduction', defaultValue: 'As Kharkhoda undergoes rapid industrial transformation, Happy Model Shekshanik Samiti invites CSR partners to co-invest in safe classrooms, functional science laboratories, ergonomic seating, and an all-weather activity canopy for rural K–12 students.', maxLength: 800, multiline: true },
  { key: 'csr.community_title', page: 'CSR', label: 'Community heading', defaultValue: 'Serving Underserved Rural Households', maxLength: 180 },
  { key: 'csr.community_intro', page: 'CSR', label: 'Community introduction', defaultValue: 'Verified student-household records demonstrate that 74.78% of our students come from families earning ₹2 Lakh or less annually, and 57.21% belong to BC/OBC, SC, and ST communities.', maxLength: 600, multiline: true },
  { key: 'csr.project_scope', page: 'CSR', label: 'Project scope description', defaultValue: 'Partners may sponsor the complete ₹59,01,299.18 infrastructure upgrade or adopt any single priority component independently, backed by milestone audits, vendor quotations, asset registers, and fund utilisation certificates.', maxLength: 700, multiline: true },
  { key: 'contact.hero_title', page: 'Contact', label: 'Hero heading', defaultValue: 'Let’s make your next step simple.', maxLength: 180 },
  { key: 'contact.hero_intro', page: 'Contact', label: 'Hero introduction', defaultValue: 'Have a question about admissions, school life, or getting in touch? Reach our team by phone, email, or a visit to campus.', maxLength: 600, multiline: true },
  { key: 'contact.section_title', page: 'Contact', label: 'Contact section heading', defaultValue: 'We’d love to hear from you.', maxLength: 180 },
  { key: 'contact.section_intro', page: 'Contact', label: 'Contact section introduction', defaultValue: 'Choose whichever way is easiest. We’ll be happy to point you in the right direction.', maxLength: 500, multiline: true },
  { key: 'contact.phone', page: 'Contact', label: 'Phone number', defaultValue: '+91 999-669-5007', maxLength: 30, kind: 'phone' },
  { key: 'contact.email', page: 'Contact', label: 'Email address', defaultValue: 'happymodelschool1987@gmail.com', maxLength: 254, kind: 'email' },
  { key: 'contact.address', page: 'Contact', label: 'Postal address', defaultValue: 'Anandpur-Jharoth,\\nKharkhoda, Sonipat,\\nHaryana – 131403', maxLength: 300, multiline: true },
  { key: 'contact.map_url', page: 'Contact', label: 'Map link', defaultValue: 'https://maps.google.com/?q=Happy+Model+School+Anandpur-Jharoth+Sonipat', maxLength: 500, kind: 'url' },
  { key: 'contact.welcome_title', page: 'Contact', label: 'Welcome heading', defaultValue: 'Nearly four decades of learning, close to home.', maxLength: 180 },
  { key: 'contact.welcome_body', page: 'Contact', label: 'Welcome description', defaultValue: 'Happy Model School is operated by Happy Model Shekshanik Samiti (Reg. No. 1336-1987). We look forward to welcoming families and community partners.', maxLength: 600, multiline: true },
  { key: 'about.title', page: 'About', label: 'About heading', defaultValue: 'About Happy Model School', maxLength: 180 },
  { key: 'about.intro', page: 'About', label: 'About introduction', defaultValue: 'Founded by Sh. Ramesh Malik under Happy Model Shekshanik Samiti (registered in 1987), Happy Model School is a non-profit K–12 institution situated in village Anandpur-Jharoth, Kharkhoda, Sonipat. For nearly four decades, we have been dedicated to providing quality, affordable education to children from surrounding rural households.', maxLength: 1000, multiline: true },
  { key: 'about.history', page: 'About', label: 'School history', defaultValue: 'Over the years, the school has mentored and prepared hundreds of rural students for admission into premier residential and merit institutions—including MNSS Rai, Sainik Schools, Military Schools, Jawahar Navodaya Vidyalayas, and Gurukuls—with alumni today serving in distinguished roles including the Indian Administrative Service (IAS) and commissioned officer ranks.', maxLength: 1000, multiline: true },
  { key: 'about.leadership_title', page: 'About', label: 'Leadership heading', defaultValue: 'Leading The Way', maxLength: 180 },
  { key: 'about.leadership_intro', page: 'About', label: 'Leadership introduction', defaultValue: 'HMS puts great pride in the dedicated educators and administrators who guide our students every day.', maxLength: 500, multiline: true },
  { key: 'about.founder_name', page: 'About', label: 'Founder names', defaultValue: 'Sh. Ramesh Malik & Smt. Shakuntala', maxLength: 180 },
  { key: 'about.founder_bio', page: 'About', label: 'Founder description', defaultValue: 'Established Happy Model Shekshanik Samiti in 1987 with a lifelong commitment to accessible rural schooling and value-based character building.', maxLength: 500, multiline: true },
  { key: 'about.principal_name', page: 'About', label: 'Principal name', defaultValue: 'Smt. Darshni Dahiya', maxLength: 120 },
  { key: 'about.principal_bio', page: 'About', label: 'Principal description', defaultValue: 'Leads academic instruction, faculty mentorship, and student welfare—balancing traditional values with modern conceptual learning.', maxLength: 500, multiline: true },
  { key: 'about.manager_name', page: 'About', label: 'Manager name', defaultValue: 'Ritoo K. Antil', maxLength: 120 },
  { key: 'about.manager_bio', page: 'About', label: 'Manager description', defaultValue: 'Alumna of MNSS Rai, Delhi University, JNU & Ashoka University; spearheading campus modernisation, governance, and institutional partnerships.', maxLength: 500, multiline: true }
];
const SITE_IMAGE_FIELDS = [
  { key: 'logo', page: 'Home', label: 'School logo', defaultPath: '/images/logo.png', defaultAlt: 'Happy Model School crest' },
  { key: 'home.hero', page: 'Home', label: 'Landing page hero', defaultPath: '/images/hero-campus.jpg', defaultAlt: '' },
  { key: 'home.athletics', page: 'Home', label: 'Athletics card', defaultPath: '/images/pillar-athletics.jpg', defaultAlt: 'Basic Athletics' },
  { key: 'home.peers', page: 'Home', label: 'Peer learning card', defaultPath: '/images/gallery-2.JPG', defaultAlt: 'Peer Learning' },
  { key: 'home.concepts', page: 'Home', label: 'Conceptual learning card', defaultPath: '/images/gallery-3.jpg', defaultAlt: 'Conceptual Learning' },
  { key: 'home.lab', page: 'Home', label: 'School life feature', defaultPath: '/images/lab.jpg', defaultAlt: 'Students learning through practical science activities' },
  { key: 'campus.hero', page: 'Campus & Life', label: 'Campus hero', defaultPath: '/images/hero-campus.jpg', defaultAlt: '' },
  { key: 'campus.gallery_1', page: 'Campus & Life', label: 'Gallery photo 1 — Quiz', defaultPath: '/images/gallery-3.jpg', defaultAlt: 'Students taking part in an inter-class maths quiz' },
  { key: 'campus.gallery_2', page: 'Campus & Life', label: 'Gallery photo 2 — Early years', defaultPath: '/images/gallery-1.JPG', defaultAlt: 'A young student on the school campus' },
  { key: 'campus.gallery_3', page: 'Campus & Life', label: 'Gallery photo 3 — Computer lab', defaultPath: '/images/lab.jpg', defaultAlt: 'Students learning computer skills in the school lab' },
  { key: 'campus.gallery_4', page: 'Campus & Life', label: 'Gallery photo 4 — Celebration', defaultPath: '/images/gallery-5.jpg', defaultAlt: 'Students participating in a school celebration' },
  { key: 'campus.gallery_5', page: 'Campus & Life', label: 'Gallery photo 5 — Classroom', defaultPath: '/images/gallery-2.JPG', defaultAlt: 'Students learning together in class' },
  { key: 'campus.gallery_6', page: 'Campus & Life', label: 'Gallery photo 6 — Staff', defaultPath: '/images/gallery-4.jpg', defaultAlt: 'Happy Model School educators and staff' },
  { key: 'contact.hero', page: 'Contact', label: 'Contact page hero', defaultPath: '/images/hero-campus.jpg', defaultAlt: 'Students gathered in the Happy Model School courtyard' },
  { key: 'about.sports', page: 'About', label: 'School story photo', defaultPath: '/images/about-race.jpg', defaultAlt: 'Students racing on sports day' },
  { key: 'about.founders', page: 'About', label: 'Founders photo', defaultPath: '/images/founders.jpg', defaultAlt: 'Sh. Ramesh Malik & Smt. Shakuntala' },
  { key: 'about.principal', page: 'About', label: 'Principal photo', defaultPath: '/images/principal.jpg', defaultAlt: 'Smt. Darshni Dahiya' },
  { key: 'about.manager', page: 'About', label: 'Manager photo', defaultPath: '/images/manager.jpg', defaultAlt: 'Ritoo K. Antil' }
];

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

function studentDatabase(res) {
  if (!paymentDb) {
    res.status(503).json({
      error: 'Fee records are not configured. Add SUPABASE_SERVICE_ROLE_KEY to the server environment.'
    });
    return null;
  }
  return paymentDb;
}

function databaseErrorMessage(operation, error) {
  const message = typeof error?.message === 'string' ? error.message : '';
  if (/<\s*(?:!doctype|html|head|body)\b/i.test(message)) {
    const statusCode = Number(error.status || error.statusCode);
    const reportedCode = message.match(/(?:Error code|HTTP)\s*(5\d{2})/i)?.[1];
    const code = Number.isInteger(statusCode) && statusCode >= 500 ? statusCode : Number(reportedCode);
    const status = code ? ` (HTTP ${code})` : '';
    return `Supabase returned an upstream gateway or SSL error${status}. No records were imported. Check the Supabase project status and API URL, then retry.`;
  }
  return `Supabase could not ${operation}: ${message || 'Unknown database error.'}`;
}

function feeLedgerErrorMessage(operation, error) {
  const message = typeof error?.message === 'string' ? error.message : '';
  if (
    /schema cache|does not exist/i.test(message) &&
    /student_fee_charges|fee_payment_allocations|admin_import_student_fee_records/i.test(message)
  ) {
    return `The monthly fee ledger is not ready. Run fee_ledger_migration.sql in Supabase, then retry.`;
  }
  return databaseErrorMessage(operation, error);
}

function adminConfiguration(res) {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!email || !password || !secret || secret.length < 32) {
    res.status(503).json({
      error: 'Admin access is not configured. Set ADMIN_EMAIL, ADMIN_PASSWORD, and a 32-character ADMIN_SESSION_SECRET on the server.'
    });
    return null;
  }
  return { email, password, secret };
}

function safeEqual(left, right) {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && crypto.timingSafeEqual(leftBytes, rightBytes);
}

function adminSessionToken(email, secret) {
  const payload = Buffer.from(JSON.stringify({
    email,
    expiresAt: Date.now() + ADMIN_SESSION_MAX_AGE,
    sessionId: crypto.randomUUID()
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function readCookie(req, name) {
  const cookieHeader = req.headers.cookie || '';
  const cookie = cookieHeader.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return cookie ? cookie.slice(name.length + 1) : '';
}

function authenticatedAdmin(req, res, next) {
  const config = adminConfiguration(res);
  if (!config) return;

  const [payload, signature, extra] = readCookie(req, ADMIN_SESSION_COOKIE).split('.');
  if (!payload || !signature || extra) {
    return res.status(401).json({ error: 'Please sign in to access the admin dashboard.' });
  }

  const expected = crypto.createHmac('sha256', config.secret).update(payload).digest('base64url');
  if (!safeEqual(signature, expected)) {
    return res.status(401).json({ error: 'Admin session is invalid. Please sign in again.' });
  }
  const revokedUntil = revokedAdminSessions.get(signature);
  if (revokedUntil) {
    if (revokedUntil > Date.now()) {
      return res.status(401).json({ error: 'Admin session has expired. Please sign in again.' });
    }
    revokedAdminSessions.delete(signature);
  }

  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (session.email !== config.email || !Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now()) {
      return res.status(401).json({ error: 'Admin session has expired. Please sign in again.' });
    }
    req.adminEmail = session.email;
    next();
  } catch {
    res.status(401).json({ error: 'Admin session is invalid. Please sign in again.' });
  }
}

function adminRequestOnly(req, res, next) {
  if (req.get('x-admin-request') !== '1') {
    return res.status(403).json({ error: 'This admin request could not be verified.' });
  }
  next();
}

function siteContentErrorMessage(error, operation = 'load site content') {
  const message = typeof error?.message === 'string' ? error.message : '';
  if (/site_content|schema cache|does not exist/i.test(message)) {
    return 'Site management is not set up yet. Run site_cms_migration.sql in Supabase, then retry.';
  }
  return databaseErrorMessage(operation, error);
}

async function loadSiteContent(db) {
  const { data, error } = await db
    .from('site_content')
    .select('content_key, content_value');
  if (error) throw error;

  const stored = new Map(data.map(({ content_key, content_value }) => [content_key, content_value]));
  const content = Object.fromEntries(SITE_TEXT_FIELDS.map(({ key, defaultValue }) => [
    key,
    stored.get(`text.${key}`) ?? defaultValue
  ]));
  const images = Object.fromEntries(SITE_IMAGE_FIELDS.map((field) => {
    const path = stored.get(`image.${field.key}`);
    const alt = stored.get(`alt.${field.key}`) ?? field.defaultAlt;
    const url = path
      ? db.storage.from(SITE_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl
      : field.defaultPath;
    return [field.key, { url, alt }];
  }));
  return { content, images };
}

function isValidImageBuffer(file) {
  if (file.mimetype === 'image/jpeg') {
    return file.buffer.length >= 3 &&
      file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff;
  }
  if (file.mimetype === 'image/png') {
    return file.buffer.length >= 8 &&
      file.buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (file.mimetype === 'image/webp') {
    return file.buffer.length >= 12 &&
      file.buffer.toString('ascii', 0, 4) === 'RIFF' &&
      file.buffer.toString('ascii', 8, 12) === 'WEBP';
  }
  return false;
}

function receiptSigningKey() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) throw new Error('Receipt downloads are not configured.');
  return crypto.createHmac('sha256', serviceKey).update('happy-model-school:receipt-download:v1').digest();
}

function createReceiptUrl(type, receiptNo) {
  const payload = Buffer.from(JSON.stringify({
    type,
    receiptNo,
    expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', receiptSigningKey()).update(payload).digest('base64url');
  return `/api/receipts/${payload}.${signature}.pdf`;
}

function receiptTokenPayload(token) {
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) return null;
  const expected = crypto.createHmac('sha256', receiptSigningKey()).update(payload).digest('base64url');
  if (!safeEqual(signature, expected)) return null;
  const details = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (
    details.type !== 'fee' ||
    typeof details.receiptNo !== 'string' ||
    !Number.isFinite(details.expiresAt) ||
    details.expiresAt <= Date.now()
  ) return null;
  return details;
}

function createReceiptPdf(receipt) {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({ size: 'A4', margin: 56, info: { Title: 'Happy Model School Payment Receipt' } });
    const chunks = [];
    document.on('data', (chunk) => chunks.push(chunk));
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);

    document.fillColor('#15345b').fontSize(21).font('Helvetica-Bold').text('HAPPY MODEL SCHOOL', { align: 'center' });
    document.moveDown(0.25).fillColor('#526175').fontSize(10).font('Helvetica')
      .text('Happy Model Shekshanik Samiti • HBSE School Code: 25860', { align: 'center' })
      .text('Anandpur-Jharoth, Kharkhoda, Sonipat, Haryana – 131403', { align: 'center' });
    document.moveDown(1.5).strokeColor('#d2a84a').lineWidth(1.5)
      .moveTo(56, document.y).lineTo(539, document.y).stroke();
    document.moveDown(1).fillColor('#15345b').fontSize(17).font('Helvetica-Bold')
      .text('FEE PAYMENT RECEIPT', { align: 'center' });
    document.moveDown(1.2);

    const rows = [
      ['Receipt number', receipt.receiptNo],
      ['Admission number', receipt.admissionNo],
      ['Student name', receipt.studentName],
      ['Class', receipt.className],
      ['Amount received', `INR ${Number(receipt.amount).toFixed(2)}`],
      ['Payment gateway', receipt.paymentMode === 'cashfree' ? 'Cashfree Payments' : 'Razorpay'],
      ['Payment status', 'PAID'],
      ['Payment date', receipt.paidAt
        ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(receipt.paidAt))
        : 'Confirmed']
    ];
    rows.forEach(([label, value], index) => {
      const y = document.y;
      if (index % 2 === 0) {
        document.save().fillColor('#f4f6f8').rect(56, y - 5, 483, 31).fill().restore();
      }
      document.fillColor('#526175').font('Helvetica').fontSize(10).text(label, 68, y + 3, { width: 170 });
      document.fillColor('#172b46').font('Helvetica-Bold').fontSize(10).text(String(value || '—'), 245, y + 3, { width: 280 });
      document.y = y + 31;
    });

    document.moveDown(1.5).fillColor('#526175').font('Helvetica').fontSize(9)
      .text('This is a computer-generated receipt for a payment confirmed by the payment gateway. Please retain it for your records.', { align: 'center' });
    document.end();
  });
}

function normalizeHeader(value) {
  return String(value || '').trim().toLowerCase().replace(/\s*:\s*/g, ':').replace(/[\s-]+/g, '_');
}

function normalizeStudentFeeRecord(source) {
  const text = (value) => value == null ? '' : String(value).trim();
  const admissionNo = text(source.admission_no).toUpperCase();
  const studentName = text(source.student_name);
  const className = text(source.class_name);
  const parentName = text(source.parent_name);
  const phone = text(source.phone);
  const rawPeriod = source.period;
  const period = rawPeriod instanceof Date && !Number.isNaN(rawPeriod.getTime())
    ? `${rawPeriod.getUTCFullYear()}-${String(rawPeriod.getUTCMonth() + 1).padStart(2, '0')}`
    : text(rawPeriod);
  const description = text(source.description) || 'Monthly fee';
  const rawMonthlyFee = source.monthly_fee;
  const monthlyFeeText = text(rawMonthlyFee);
  const monthlyFee = typeof rawMonthlyFee === 'number'
    ? rawMonthlyFee
    : monthlyFeeText ? Number(monthlyFeeText) : Number.NaN;

  if (!/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(admissionNo)) throw new Error('Invalid admission_no.');
  if (!studentName || studentName.length > 120) throw new Error('student_name is required and must be at most 120 characters.');
  if (!className || className.length > 80) throw new Error('class_name is required and must be at most 80 characters.');
  if (!parentName || parentName.length > 120) throw new Error('parent_name is required and must be at most 120 characters.');
  if (!phone || phone.length > 30) throw new Error('phone is required and must be at most 30 characters.');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('period must use YYYY-MM format, such as 2026-01.');
  if (!description || description.length > 120) throw new Error('description must be at most 120 characters.');
  if (!Number.isFinite(monthlyFee) || monthlyFee < 0 || monthlyFee > 99999999.99 || Math.round(monthlyFee * 100) !== monthlyFee * 100) {
    throw new Error('monthly_fee must be a non-negative amount with at most two decimal places.');
  }

  let feeBreakdown = {};
  const rawBreakdown = source.fee_breakdown;
  if (typeof rawBreakdown === 'string' && rawBreakdown.trim()) {
    feeBreakdown = JSON.parse(rawBreakdown);
  } else if (rawBreakdown && typeof rawBreakdown === 'object' && !Array.isArray(rawBreakdown)) {
    feeBreakdown = rawBreakdown;
  } else if (rawBreakdown != null && text(rawBreakdown) !== '') {
    throw new Error('fee_breakdown must be a JSON object or blank.');
  }
  if (!feeBreakdown || Array.isArray(feeBreakdown) || typeof feeBreakdown !== 'object') {
    throw new Error('fee_breakdown must be a JSON object or blank.');
  }
  Object.entries(feeBreakdown).forEach(([label, amount]) => {
    if (!label.trim() || typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
      throw new Error('fee_breakdown values must be non-negative numbers with non-empty labels.');
    }
  });

  return {
    admission_no: admissionNo,
    student_name: studentName,
    class_name: className,
    parent_name: parentName,
    phone,
    period,
    description,
    monthly_fee: Number(monthlyFee.toFixed(2)),
    fee_breakdown: feeBreakdown
  };
}

async function parseStudentWorkbook(buffer) {
  const rows = await readSheet(buffer);
  if (!rows || rows.length < 2) throw new Error('The workbook must contain a header row and at least one student row.');
  if (rows.length > MAX_IMPORT_ROWS + 1) {
    throw new Error(`The workbook can contain at most ${MAX_IMPORT_ROWS} student rows.`);
  }

  const headers = rows[0].map(normalizeHeader);
  const required = ['admission_no', 'student_name', 'class_name', 'parent_name', 'phone', 'period', 'monthly_fee'];
  const positions = new Map(headers.map((header, index) => [header, index]));
  const missing = required.filter((header) => !positions.has(header));
  if (missing.length) throw new Error(`Missing required columns: ${missing.join(', ')}.`);
  const seenMonthlyCharges = new Set();
  const records = [];
  const issues = [];

  rows.slice(1).forEach((row, rowIndex) => {
    if (row.every((value) => value == null || String(value).trim() === '')) return;
    try {
      const get = (header) => {
        const value = positions.has(header) ? row[positions.get(header)] : '';
        return value;
      };
      const record = normalizeStudentFeeRecord(Object.fromEntries(
        headers.map((header, index) => [header, row[index]])
      ));
      const chargeKey = `${record.admission_no}:${record.period}`;
      if (seenMonthlyCharges.has(chargeKey)) throw new Error('Duplicate student and period in this workbook.');
      seenMonthlyCharges.add(chargeKey);
      records.push(record);
    } catch (error) {
      issues.push(`Row ${rowIndex + 2}: ${error.message}`);
    }
  });

  if (issues.length) throw new Error(`Import cancelled; no student records were changed. ${issues.slice(0, 10).join(' ')}`);
  if (!records.length) throw new Error('The workbook contains no student fee rows to import.');
  return records;
}

function amountInPaise(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return null;
  const paise = Math.round((value + Number.EPSILON) * 100);
  return Number.isSafeInteger(paise) ? paise : null;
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

async function createDonationGatewayOrder(provider, donation, receiptNo, amountPaise, credentials) {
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
        notes: { purpose: 'school_donation', anonymous: String(donation.is_anonymous) }
      })
    });

    return {
      orderId: order.id,
      checkout: { keyId: credentials.keyId, amount: order.amount, currency: order.currency }
    };
  }

  if (!donation.donor_phone) {
    throw new Error('Cashfree requires a phone number for checkout. Choose Razorpay to keep this donation anonymous.');
  }

  const orderId = `HMSD${Date.now()}${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const order = await gatewayRequest(`${cashfreeApiBase(credentials.environment)}/orders`, {
    method: 'POST',
    headers: cashfreeHeaders(credentials, crypto.randomUUID()),
    body: JSON.stringify({
      order_id: orderId,
      order_amount: amount,
      order_currency: 'INR',
      customer_details: {
        customer_id: `donor_${crypto.randomUUID().replace(/-/g, '')}`,
        customer_name: donation.donor_name,
        customer_phone: donation.donor_phone,
        customer_email: donation.donor_email
      },
      order_meta: {
        return_url: `${baseUrl}/payment?payment=cashfree&purpose=donation&order_id={order_id}`
      },
      order_expiry_time: expiry.toISOString(),
      order_note: 'Happy Model School donation'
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

async function getPendingDonation(db, provider, orderId) {
  const { data, error } = await db
    .from('donations')
    .select('receipt_no, amount, payment_mode, order_id, payment_status')
    .eq('order_id', orderId)
    .eq('payment_mode', provider)
    .maybeSingle();

  if (error) throw new Error(`Could not load the donation record: ${error.message}`);
  if (!data) throw new Error('Donation order was not found.');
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
    throw new Error('Razorpay has not confirmed a captured payment for this order.');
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
    throw new Error('Cashfree has not confirmed a paid order for this amount.');
  }

  const payments = await gatewayRequest(`${base}/orders/${encodeURIComponent(orderId)}/payments`, { headers });
  const payment = payments.find((item) =>
    item.payment_status === 'SUCCESS' &&
    item.payment_currency === 'INR' &&
    amountInPaise(item.payment_amount) === amountInPaise(transaction.amount_paid)
  );
  if (!payment) throw new Error('Cashfree has not confirmed a successful payment for this amount.');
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
      payment_mode: provider,
      download_url: createReceiptUrl('fee', receipt.receipt_no)
    }
  };
}

async function recordConfirmedDonation(db, donation, provider, paymentId) {
  const { data, error } = await db.rpc('complete_donation_payment', {
    p_order_id: donation.order_id,
    p_gateway_payment_id: paymentId
  });
  if (error) throw new Error(`The gateway confirmed the donation, but the donation ledger could not be updated: ${error.message}`);

  const receipt = Array.isArray(data) ? data[0] : data;
  if (!receipt) throw new Error('The gateway confirmed the donation, but no receipt was returned from the donation ledger.');
  return {
    success: true,
    receipt: {
      receipt_no: receipt.receipt_no,
      amount_paid: receipt.amount,
      payment_mode: provider
    }
  };
}
// Explicit routes for clean multi-page URLs
const cleanPages = ['about', 'campus', 'csr', 'contact', 'legal'];
cleanPages.forEach((route) => {
  app.get(`/${route}`, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', `${route}.html`));
  });
});

app.get(['/fees', '/payment'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'fees.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// Serve static CSS, JS, and images
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/admin/login', adminRequestOnly, (req, res) => {
  const config = adminConfiguration(res);
  if (!config) return;

  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!safeEqual(email, config.email) || !safeEqual(password, config.password)) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }

  for (const [signature, expiresAt] of revokedAdminSessions) {
    if (expiresAt <= Date.now()) revokedAdminSessions.delete(signature);
  }
  res.cookie(ADMIN_SESSION_COOKIE, adminSessionToken(config.email, config.secret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: ADMIN_SESSION_MAX_AGE
  });
  res.set('Cache-Control', 'no-store');
  res.json({ authenticated: true, email: config.email });
});

app.get('/api/admin/session', authenticatedAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ authenticated: true, email: req.adminEmail });
});

app.get('/api/site-content', async (req, res) => {
  if (!paymentDb) {
    return res.json({
      content: Object.fromEntries(SITE_TEXT_FIELDS.map(({ key, defaultValue }) => [key, defaultValue])),
      images: Object.fromEntries(SITE_IMAGE_FIELDS.map(({ key, defaultPath, defaultAlt }) => [
        key,
        { url: defaultPath, alt: defaultAlt }
      ]))
    });
  }
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await loadSiteContent(paymentDb));
  } catch (error) {
    console.error('Could not load public site content:', error);
    res.status(503).json({ error: siteContentErrorMessage(error) });
  }
});

app.get('/api/admin/site-content', authenticatedAdmin, async (req, res) => {
  const db = paymentAdmin(res);
  if (!db) return;
  try {
    const { content, images } = await loadSiteContent(db);
    res.set('Cache-Control', 'no-store');
    res.json({ fields: SITE_TEXT_FIELDS, images: SITE_IMAGE_FIELDS, content, currentImages: images });
  } catch (error) {
    console.error('Could not load admin site content:', error);
    res.status(503).json({ error: siteContentErrorMessage(error) });
  }
});

app.put('/api/admin/site-content', authenticatedAdmin, adminRequestOnly, async (req, res) => {
  const entries = req.body?.content;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
    return res.status(400).json({ error: 'Submit site content as a field-value object.' });
  }

  const fieldMap = new Map(SITE_TEXT_FIELDS.map((field) => [field.key, field]));
  const records = [];
  for (const [key, value] of Object.entries(entries)) {
    const field = fieldMap.get(key);
    if (!field) return res.status(400).json({ error: `Unknown site content field: ${key}.` });
    if (typeof value !== 'string' || value.trim().length === 0 || value.length > field.maxLength) {
      return res.status(400).json({ error: `${field.label} must contain 1–${field.maxLength} characters.` });
    }

    const normalized = value.trim();
    if (field.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      return res.status(400).json({ error: 'Enter a valid contact email address.' });
    }
    if (
      field.kind === 'phone' &&
      (!/^\+?[0-9][0-9(). -]*$/.test(normalized) || normalized.replace(/\D/g, '').length < 7 || normalized.replace(/\D/g, '').length > 15)
    ) {
      return res.status(400).json({ error: 'Enter a valid contact phone number.' });
    }
    if (field.kind === 'url') {
      let url;
      try {
        url = new URL(normalized);
      } catch {
        return res.status(400).json({ error: 'The map link must be a complete HTTP or HTTPS URL.' });
      }
      if (!['http:', 'https:'].includes(url.protocol)) {
        return res.status(400).json({ error: 'The map link must use HTTP or HTTPS.' });
      }
    }
    records.push({ content_key: `text.${key}`, content_value: normalized });
  }

  const db = paymentAdmin(res);
  if (!db) return;
  if (!records.length) return res.status(400).json({ error: 'No site content fields were submitted.' });
  try {
    const { error } = await db.from('site_content').upsert(records, { onConflict: 'content_key' });
    if (error) throw error;
    res.json({ saved: records.length });
  } catch (error) {
    console.error('Could not save admin site content:', error);
    res.status(503).json({ error: siteContentErrorMessage(error, 'save site content') });
  }
});

app.post('/api/admin/site-media/:slot', authenticatedAdmin, adminRequestOnly, (req, res) => {
  siteMediaUpload.single('file')(req, res, async (uploadError) => {
    if (uploadError) {
      const message = uploadError.code === 'LIMIT_FILE_SIZE'
        ? 'Images must be 5 MB or smaller.'
        : uploadError.message;
      return res.status(400).json({ error: message || 'Could not receive the image.' });
    }

    const field = SITE_IMAGE_FIELDS.find(({ key }) => key === req.params.slot);
    if (!field) return res.status(404).json({ error: 'Choose a valid website image slot.' });
    if (!req.file || !isValidImageBuffer(req.file)) {
      return res.status(400).json({ error: 'Upload a valid JPEG, PNG, or WebP image.' });
    }
    const alt = typeof req.body?.alt === 'string' ? req.body.alt.trim() : '';
    if (alt.length > 200) return res.status(400).json({ error: 'Image description must be 200 characters or fewer.' });

    const db = paymentAdmin(res);
    if (!db) return;
    const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[req.file.mimetype];
    const objectPath = `${field.key}/${crypto.randomUUID()}.${extension}`;
    try {
      const { error: uploadError } = await db.storage
        .from(SITE_MEDIA_BUCKET)
        .upload(objectPath, req.file.buffer, {
          cacheControl: '3600',
          contentType: req.file.mimetype,
          upsert: false
        });
      if (uploadError) throw uploadError;

      const { data: previousRows, error: previousError } = await db
        .from('site_content')
        .select('content_key, content_value')
        .in('content_key', [`image.${field.key}`, `alt.${field.key}`]);
      if (previousError) throw previousError;
      const { error: contentError } = await db.from('site_content').upsert([
        { content_key: `image.${field.key}`, content_value: objectPath },
        { content_key: `alt.${field.key}`, content_value: alt || field.defaultAlt }
      ], { onConflict: 'content_key' });
      if (contentError) throw contentError;

      const previousPath = previousRows.find(({ content_key }) => content_key === `image.${field.key}`)?.content_value;
      let warning;
      if (previousPath && previousPath !== objectPath) {
        try {
          const { error: cleanupError } = await db.storage.from(SITE_MEDIA_BUCKET).remove([previousPath]);
          if (cleanupError) throw cleanupError;
        } catch (cleanupError) {
          console.error('Could not remove the replaced site image:', cleanupError);
          warning = 'The new image is live, but the previous stored photo could not be cleaned up.';
        }
      }
      const url = db.storage.from(SITE_MEDIA_BUCKET).getPublicUrl(objectPath).data.publicUrl;
      res.json({ image: { url, alt: alt || field.defaultAlt }, warning });
    } catch (error) {
      console.error('Could not upload admin site image:', error);
      try {
        const { error: cleanupError } = await db.storage.from(SITE_MEDIA_BUCKET).remove([objectPath]);
        if (cleanupError) console.error('Could not clean up the failed site image upload:', cleanupError);
      } catch (cleanupError) {
        console.error('Could not clean up the failed site image upload:', cleanupError);
      }
      res.status(503).json({ error: siteContentErrorMessage(error, 'upload the site image') });
    }
  });
});

app.delete('/api/admin/site-media/:slot', authenticatedAdmin, adminRequestOnly, async (req, res) => {
  const field = SITE_IMAGE_FIELDS.find(({ key }) => key === req.params.slot);
  if (!field) return res.status(404).json({ error: 'Choose a valid website image slot.' });
  const db = paymentAdmin(res);
  if (!db) return;

  try {
    const { data: rows, error: lookupError } = await db
      .from('site_content')
      .select('content_key, content_value')
      .in('content_key', [`image.${field.key}`, `alt.${field.key}`]);
    if (lookupError) throw lookupError;
    const objectPath = rows.find(({ content_key }) => content_key === `image.${field.key}`)?.content_value;
    const { error: deleteError } = await db
      .from('site_content')
      .delete()
      .in('content_key', [`image.${field.key}`, `alt.${field.key}`]);
    if (deleteError) throw deleteError;

    let warning;
    if (objectPath) {
      try {
        const { error: storageError } = await db.storage.from(SITE_MEDIA_BUCKET).remove([objectPath]);
        if (storageError) throw storageError;
      } catch (storageError) {
        console.error('Could not remove the reset site image:', storageError);
        warning = 'The default image is restored, but the uploaded photo could not be removed from storage.';
      }
    }
    res.json({ image: { url: field.defaultPath, alt: field.defaultAlt }, warning });
  } catch (error) {
    console.error('Could not reset the site image:', error);
    res.status(503).json({ error: siteContentErrorMessage(error, 'reset the site image') });
  }
});

app.get('/api/admin/students', authenticatedAdmin, async (req, res) => {
  const db = paymentAdmin(res);
  if (!db) return;

  const rawPage = Number.parseInt(req.query.page, 10);
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const pageSize = 25;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  if (search.length > 100) return res.status(400).json({ error: 'Search text must be 100 characters or fewer.' });

  try {
    let query = db
      .from('students')
      .select('admission_no, student_name, class_name, parent_name, phone, pending_fee', { count: 'exact' })
      .order('admission_no', { ascending: true })
      .range((page - 1) * pageSize, page * pageSize - 1);
    if (search) {
      const filter = search.replace(/[%_*\\]/g, '\\$&');
      query = /^\d+$/.test(search)
        ? query.ilike('admission_no', `%${filter}%`)
        : query.ilike('student_name', `%${filter}%`);
    }

    const { data: students, count, error: studentError } = await query;
    if (studentError) throw studentError;

    let charges = [];
    if (students.length) {
      const { data, error: chargeError } = await db
        .from('student_fee_charges')
        .select('admission_no, period, description, amount, paid_amount, fee_breakdown')
        .in('admission_no', students.map((student) => student.admission_no))
        .order('period', { ascending: true });
      if (chargeError) throw chargeError;
      charges = data;
    }

    const chargesByAdmission = new Map();
    charges.forEach((charge) => {
      const studentCharges = chargesByAdmission.get(charge.admission_no) || [];
      studentCharges.push({
        ...charge,
        balance: Math.max(Number(charge.amount) - Number(charge.paid_amount), 0)
      });
      chargesByAdmission.set(charge.admission_no, studentCharges);
    });

    const records = students.map((student) => {
      const studentCharges = chargesByAdmission.get(student.admission_no) || [];
      studentCharges.sort((a, b) => {
        if (a.period === 'opening') return b.period === 'opening' ? 0 : -1;
        if (b.period === 'opening') return 1;
        return a.period.localeCompare(b.period);
      });
      return {
        ...student,
        pending_fee: studentCharges.reduce((total, charge) => total + charge.balance, 0),
        charges: studentCharges
      };
    });

    res.set('Cache-Control', 'no-store');
    res.json({ students: records, count: count || 0, page, pageSize });
  } catch (error) {
    console.error('Could not load admin student records:', error);
    res.status(502).json({ error: feeLedgerErrorMessage('load admin student records', error) });
  }
});

app.post('/api/admin/students', authenticatedAdmin, adminRequestOnly, async (req, res) => {
  let record;
  try {
    record = normalizeStudentFeeRecord(req.body || {});
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Check the student and monthly fee details.' });
  }

  const db = paymentAdmin(res);
  if (!db) return;
  const { data, error } = await db.rpc('admin_import_student_fee_records', { p_records: [record] });
  if (error) {
    console.error('Could not save an admin student fee record:', error);
    const conflict = /already has a payment|checkout is active|cannot be changed/i.test(error.message || '');
    const message = feeLedgerErrorMessage('save the monthly fee record', error);
    return res.status(conflict ? 409 : 502).json({ error: message });
  }

  const result = Array.isArray(data) ? data[0] : data;
  res.status(201).json({
    imported: result?.imported_rows || 1,
    chargesChanged: result?.charges_changed || 0
  });
});

app.delete('/api/admin/students/:admissionNo', authenticatedAdmin, adminRequestOnly, async (req, res) => {
  const admissionNo = String(req.params.admissionNo || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(admissionNo)) {
    return res.status(400).json({ error: 'Enter a valid admission number.' });
  }

  const db = paymentAdmin(res);
  if (!db) return;
  try {
    const { data: transactions, error: transactionError } = await db
      .from('fee_transactions')
      .select('id')
      .eq('admission_no', admissionNo)
      .limit(1);
    if (transactionError) throw transactionError;
    if (transactions.length) {
      return res.status(409).json({
        error: 'This student has fee transaction history and cannot be deleted. Payment records are retained for audit and receipts.'
      });
    }

    const { data, error } = await db
      .from('students')
      .delete()
      .eq('admission_no', admissionNo)
      .select('admission_no');
    if (error) throw error;
    if (!data.length) return res.status(404).json({ error: 'Student record not found.' });
    res.json({ deleted: true, admission_no: admissionNo });
  } catch (error) {
    console.error('Could not delete admin student record:', error);
    const conflict = error.code === '23503';
    res.status(conflict ? 409 : 502).json({
      error: conflict
        ? 'This student is linked to fee transaction history and cannot be deleted.'
        : databaseErrorMessage('delete the student record', error)
    });
  }
});

app.post('/api/admin/logout', adminRequestOnly, (req, res) => {
  const config = adminConfiguration(res);
  if (!config) return;
  const [payload, signature, extra] = readCookie(req, ADMIN_SESSION_COOKIE).split('.');
  if (payload && signature && !extra) {
    const expected = crypto.createHmac('sha256', config.secret).update(payload).digest('base64url');
    if (safeEqual(signature, expected)) {
      revokedAdminSessions.set(signature, Date.now() + ADMIN_SESSION_MAX_AGE);
    }
  }
  res.clearCookie(ADMIN_SESSION_COOKIE, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/'
  });
  res.json({ authenticated: false });
});

app.get('/api/admin/students/template.xlsx', authenticatedAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.download(path.join(__dirname, 'templates', 'student-fees-template.xlsx'), 'hms-student-fees-template.xlsx', (error) => {
    if (error && !res.headersSent) {
      console.error('Could not download the student fee template:', error);
      res.status(500).json({ error: 'Could not download the Excel template.' });
    }
  });
});

app.post('/api/admin/students/import', authenticatedAdmin, adminRequestOnly, (req, res) => {
  adminUpload.single('file')(req, res, async (uploadError) => {
    if (uploadError) {
      const message = uploadError.code === 'LIMIT_FILE_SIZE'
        ? 'The Excel file must be 5 MB or smaller.'
        : uploadError.message;
      return res.status(400).json({ error: message || 'Could not receive the Excel file.' });
    }
    if (!req.file || !req.file.originalname.toLowerCase().endsWith('.xlsx')) {
      return res.status(400).json({ error: 'Choose an Excel workbook in .xlsx format.' });
    }
    if (req.file.buffer.length < 4 || req.file.buffer[0] !== 0x50 || req.file.buffer[1] !== 0x4b) {
      return res.status(400).json({ error: 'The uploaded file is not a valid .xlsx workbook.' });
    }

    try {
      const records = await parseStudentWorkbook(req.file.buffer);
      const db = paymentAdmin(res);
      if (!db) return;
      const { data, error } = await db.rpc('admin_import_student_fee_records', { p_records: records });
      if (error) {
        const conflict = /already has a payment|checkout is active|cannot be changed/i.test(error.message || '');
        const saveError = new Error(feeLedgerErrorMessage('save monthly fee records', error));
        saveError.status = conflict ? 409 : 502;
        throw saveError;
      }
      const result = Array.isArray(data) ? data[0] : data;
      if (!result) {
        const saveError = new Error('Supabase did not confirm the monthly fee import.');
        saveError.status = 502;
        throw saveError;
      }
      res.json({ imported: result.imported_rows, chargesChanged: result.charges_changed });
    } catch (error) {
      console.error('Could not import student fee workbook:', error);
      res.status(error.status || 400).json({ error: error.message || 'Could not import the student fee workbook.' });
    }
  });
});

app.get('/api/receipts/:token.pdf', async (req, res) => {
  try {
    const token = receiptTokenPayload(req.params.token);
    if (!token) return res.status(404).send('This receipt download link is invalid or has expired.');
    const db = paymentAdmin(res);
    if (!db) return;

    let receipt;
    if (token.type === 'fee') {
      const { data: transaction, error: transactionError } = await db
        .from('fee_transactions')
        .select('receipt_no, admission_no, amount_paid, payment_mode, status, paid_at')
        .eq('receipt_no', token.receiptNo)
        .eq('status', 'PAID')
        .maybeSingle();
      if (transactionError) throw new Error(`Could not load the fee receipt: ${transactionError.message}`);
      if (!transaction) return res.status(404).send('The paid fee receipt was not found.');

      const { data: student, error: studentError } = await db
        .from('students')
        .select('student_name, class_name')
        .eq('admission_no', transaction.admission_no)
        .maybeSingle();
      if (studentError) throw new Error(`Could not load student details for the receipt: ${studentError.message}`);
      receipt = {
        type: 'fee',
        receiptNo: transaction.receipt_no,
        admissionNo: transaction.admission_no,
        studentName: student?.student_name || 'Student',
        className: student?.class_name || '—',
        amount: transaction.amount_paid,
        paymentMode: transaction.payment_mode,
        paidAt: transaction.paid_at
      };
    }

    const pdf = await createReceiptPdf(receipt);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${receipt.receiptNo}.pdf"`,
      'Cache-Control': 'private, no-store'
    });
    res.send(pdf);
  } catch (error) {
    console.error('Could not create receipt PDF:', error);
    res.status(500).send('Could not create this receipt. Please contact the school office.');
  }
});

// API: Fetch student fee dues by Admission Number
app.get('/api/fees/:admissionNo', async (req, res) => {
  const { admissionNo } = req.params;
  const db = studentDatabase(res);
  if (!db) return;

  const { data: student, error: studentError } = await db
    .from('students')
    .select('admission_no, student_name, class_name, parent_name, phone')
    .eq('admission_no', admissionNo.trim().toUpperCase())
    .maybeSingle();

  if (studentError) {
    console.error('Could not load student fee details:', studentError);
    return res.status(500).json({ error: 'Could not load fee records. Please contact the school office.' });
  }
  if (!student) {
    return res.status(404).json({ error: 'Student Admission Number not found.' });
  }

  const { data: charges, error: chargeError } = await db
    .from('student_fee_charges')
    .select('period, description, amount, paid_amount, fee_breakdown')
    .eq('admission_no', student.admission_no)
    .order('period', { ascending: true });
  if (chargeError) {
    console.error('Could not load monthly fee charges:', chargeError);
    return res.status(503).json({
      error: feeLedgerErrorMessage('load monthly fee charges', chargeError)
    });
  }

  const dueCharges = charges
    .map((charge) => ({
      ...charge,
      balance: Math.max(Number(charge.amount) - Number(charge.paid_amount), 0)
    }))
    .filter((charge) => charge.balance > 0);
  const feeBreakdown = {};
  dueCharges.forEach((charge) => {
    const periodLabel = charge.period === 'opening' ? 'Opening balance' : charge.period;
    const components = Object.entries(charge.fee_breakdown || {});
    const componentTotal = components.reduce((total, [, amount]) => total + Number(amount), 0);
    const canShowComponents =
      components.length > 0 &&
      Math.abs(componentTotal - Number(charge.amount)) < 0.01 &&
      Math.abs(charge.balance - Number(charge.amount)) < 0.01;

    if (canShowComponents) {
      components.forEach(([label, amount]) => {
        feeBreakdown[`${periodLabel} — ${label}`] = amount;
      });
    } else {
      feeBreakdown[`${periodLabel} — ${charge.description}`] = charge.balance;
    }
  });
  res.json({
    ...student,
    pending_fee: dueCharges.reduce((total, charge) => total + charge.balance, 0),
    fee_breakdown: feeBreakdown
  });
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

app.post('/api/donations/:provider/orders', async (req, res) => {
  const { provider } = req.params;
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const isAnonymous = body.is_anonymous === true;
  const rawAmount = typeof body.amount === 'string'
    ? body.amount.trim()
    : typeof body.amount === 'number' && Number.isFinite(body.amount)
      ? String(body.amount)
      : '';
  const amountPaise = /^\d+(?:\.\d{1,2})?$/.test(rawAmount)
    ? amountInPaise(rawAmount)
    : null;

  if (!amountPaise || amountPaise < 100 || amountPaise > 9_999_999_999) {
    return res.status(400).json({ error: 'Enter a valid donation amount of at least ₹1.00.' });
  }
  if (body.policy_agreed !== true) {
    return res.status(400).json({ error: 'Accept the payment policies before continuing.' });
  }
  if (body.message != null && typeof body.message !== 'string') {
    return res.status(400).json({ error: 'The donation message must be text.' });
  }
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (message.length > 1000) {
    return res.status(400).json({ error: 'The donation message must be 1,000 characters or fewer.' });
  }
  if (isAnonymous && provider === 'cashfree') {
    return res.status(400).json({
      error: 'Cashfree requires a phone number for checkout. Choose Razorpay to keep this donation anonymous.'
    });
  }

  let donorName = null;
  let donorPhone = null;
  let donorEmail = null;
  if (!isAnonymous) {
    donorName = typeof body.donor_name === 'string' ? body.donor_name.trim() : '';
    const rawPhone = typeof body.donor_phone === 'string' ? body.donor_phone.trim() : '';
    const phoneDigits = rawPhone.replace(/\D/g, '');
    donorPhone = phoneDigits.length === 12 && phoneDigits.startsWith('91')
      ? phoneDigits.slice(2)
      : phoneDigits;
    donorEmail = typeof body.donor_email === 'string' ? body.donor_email.trim().toLowerCase() : '';

    if (!donorName || donorName.length > 120) {
      return res.status(400).json({ error: 'Enter a name of 1 to 120 characters, or choose Anonymous Donation.' });
    }
    if (!/^\d{10}$/.test(donorPhone)) {
      return res.status(400).json({ error: 'Enter a valid 10-digit phone number.' });
    }
    if (
      donorEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(donorEmail)
    ) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
  }

  const db = paymentAdmin(res);
  if (!db) return;

  try {
    const { error: ledgerError } = await db.from('donations').select('id').limit(0);
    if (ledgerError) {
      throw new Error(`Donation ledger is unavailable. Run donations_migration.sql in Supabase. ${ledgerError.message}`);
    }

    const credentials = providerCredentials(provider);
    const receiptNo = `HMS-DON-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const donation = {
      is_anonymous: isAnonymous,
      donor_name: donorName,
      donor_phone: donorPhone,
      donor_email: donorEmail,
      message: message || null
    };
    const gatewayOrder = await createDonationGatewayOrder(provider, donation, receiptNo, amountPaise, credentials);
    const { error: insertError } = await db.from('donations').insert({
      ...donation,
      receipt_no: receiptNo,
      amount: amountPaise / 100,
      payment_mode: provider,
      payment_status: 'PENDING',
      order_id: gatewayOrder.orderId
    });

    if (insertError) throw new Error(`Could not save the pending donation in the school ledger: ${insertError.message}`);
    res.json({
      provider,
      environment: credentials.environment,
      orderId: gatewayOrder.orderId,
      amount: amountPaise,
      currency: 'INR',
      ...gatewayOrder.checkout
    });
  } catch (error) {
    console.error(`Could not create ${provider} donation order:`, error);
    const status = error.status === 401 || error.status === 403 ? 502 : 503;
    res.status(status).json({ error: error.message || 'Could not start donation checkout. Please try again.' });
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

app.post('/api/donations/:provider/verify', async (req, res) => {
  const { provider } = req.params;
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const db = paymentAdmin(res);
  if (!db) return;

  try {
    const credentials = providerCredentials(provider);
    const orderId = provider === 'razorpay'
      ? body.razorpay_order_id
      : body.order_id;
    if (typeof orderId !== 'string' || !orderId) {
      return res.status(400).json({ error: 'Payment verification details are invalid.' });
    }
    const donation = await getPendingDonation(db, provider, orderId);
    const transaction = {
      gateway_order_id: donation.order_id,
      amount_paid: donation.amount
    };
    const paymentId = provider === 'razorpay'
      ? await verifyRazorpayPayment(transaction, body, credentials)
      : await verifyCashfreePayment(transaction, body, credentials);
    res.json(await recordConfirmedDonation(db, donation, provider, paymentId));
  } catch (error) {
    console.error(`Could not verify ${provider} donation:`, error);
    const status = error.message === 'Donation order was not found.' ? 404 : 400;
    res.status(status).json({ error: error.message || 'Could not verify donation. Please contact the school office before retrying.' });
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
