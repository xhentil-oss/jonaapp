const express = require('express');
const Stripe = require('stripe');
const db = require('../config/db');
const auth = require('../middleware/authMiddleware');

const router = express.Router();
const stripe = process.env.STRIPE_SECRET_KEY ? Stripe(process.env.STRIPE_SECRET_KEY) : null;

// Faqja ku kthehet përdoruesi i aplikacionit mobil pas pagesës (skedar statik në cPanel)
const PUBLIC_URL = (process.env.PUBLIC_URL || 'https://app.jonacademy.com').replace(/\/$/, '');
const appOrigins = ['capacitor://localhost', 'https://localhost', 'http://localhost'];
// Aplikacioni web shërbehet edhe nga vetë serveri (PUBLIC_URL), ndaj është gjithmonë origjinë web.
const webOrigins = [PUBLIC_URL, ...(process.env.ALLOWED_ORIGINS || '').split(',')]
  .map(o => o.trim()).filter(o => /^https?:\/\//.test(o) && !appOrigins.includes(o));

function returnUrls(origin, itemPath) {
  // Web-i kthehet te aplikacioni web; aplikacioni mobil te një faqe statike ("mbyll dritaren")
  if (origin && webOrigins.includes(origin)) {
    return {
      success_url: `${origin}/checkout/${itemPath}?status=success`,
      cancel_url: `${origin}/checkout/${itemPath}?status=cancel`,
    };
  }
  return {
    success_url: `${PUBLIC_URL}/pagesa.html?status=success`,
    cancel_url: `${PUBLIC_URL}/pagesa.html?status=cancel`,
  };
}

const intervalSql = cycle => (cycle === 'yearly' ? 'INTERVAL 1 YEAR' : 'INTERVAL 1 MONTH');

// POST /api/payments/checkout-session — krijon një seancë Stripe Checkout
router.post('/checkout-session', auth, async (req, res) => {
  if (!stripe) return res.status(503).json({ error: 'Pagesat nuk janë konfiguruar ende' });
  const { course_id, plan_id } = req.body;

  try {
    const [[user]] = await db.query('SELECT id, email FROM users WHERE id = ?', [req.user.id]);
    if (!user) return res.status(404).json({ error: 'Përdoruesi nuk u gjet' });

    let params;
    if (course_id) {
      const [[course]] = await db.query('SELECT id, title, price FROM courses WHERE id = ?', [course_id]);
      if (!course) return res.status(404).json({ error: 'Kursi nuk u gjet' });
      const amount = Math.round(Number(course.price) * 100);
      if (!(amount > 0)) return res.status(400).json({ error: 'Ky kurs është falas' });

      const [[existing]] = await db.query(
        'SELECT id FROM enrollments WHERE user_id = ? AND course_id = ?', [user.id, course.id]
      );
      if (existing) return res.status(409).json({ error: 'Ke tashmë akses në këtë kurs' });

      params = {
        mode: 'payment',
        line_items: [{
          quantity: 1,
          price_data: { currency: 'eur', unit_amount: amount, product_data: { name: course.title } },
        }],
        metadata: { user_id: String(user.id), course_id: String(course.id) },
        ...returnUrls(req.headers.origin, course.id),
      };
    } else if (plan_id) {
      const [[plan]] = await db.query('SELECT * FROM subscription_plans WHERE id = ?', [plan_id]);
      if (!plan) return res.status(404).json({ error: 'Plani nuk u gjet' });
      const metadata = { user_id: String(user.id), plan_id: String(plan.id) };

      params = {
        mode: 'subscription',
        line_items: [{
          quantity: 1,
          price_data: {
            currency: 'eur',
            unit_amount: Math.round(Number(plan.price) * 100),
            recurring: { interval: plan.billing_cycle === 'yearly' ? 'year' : 'month' },
            product_data: { name: `Abonim ${plan.name}` },
          },
        }],
        metadata,
        subscription_data: { metadata },
        ...returnUrls(req.headers.origin, plan.billing_cycle === 'yearly' ? 'sub-vjetor' : 'sub-mujor'),
      };
    } else {
      return res.status(400).json({ error: 'course_id ose plan_id është i detyrueshëm' });
    }

    const session = await stripe.checkout.sessions.create({
      ...params,
      customer_email: user.email,
      client_reference_id: String(user.id),
      locale: 'auto',
    });
    res.json({ url: session.url, id: session.id });
  } catch (err) {
    console.error('Stripe checkout error:', err.message);
    res.status(500).json({ error: 'Pagesa nuk mund të niste. Provo përsëri.' });
  }
});

// Regjistron pagesën dhe jep aksesin — një herë për çdo seancë (stripe_ref unik)
async function fulfillSession(session) {
  const userId = Number(session.metadata?.user_id);
  const courseId = session.metadata?.course_id ? Number(session.metadata.course_id) : null;
  const planId = session.metadata?.plan_id ? Number(session.metadata.plan_id) : null;
  if (!userId || (!courseId && !planId)) return;

  const amount = (session.amount_total || 0) / 100;
  const currency = (session.currency || 'eur').toUpperCase();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[done]] = await conn.query('SELECT id FROM payments WHERE stripe_ref = ?', [session.id]);
    if (done) { await conn.rollback(); return; }

    if (courseId) {
      await conn.query(
        'INSERT INTO enrollments (user_id, course_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE id = id',
        [userId, courseId]
      );
      await conn.query(
        `INSERT INTO payments (user_id, course_id, amount, currency, payment_method, status, stripe_ref)
         VALUES (?, ?, ?, ?, 'stripe', 'i_suksesshem', ?)`,
        [userId, courseId, amount, currency, session.id]
      );
    } else {
      const [[plan]] = await conn.query('SELECT billing_cycle FROM subscription_plans WHERE id = ?', [planId]);
      const [result] = await conn.query(
        `INSERT INTO subscriptions (user_id, plan_id, status, renews_at, stripe_subscription_id)
         VALUES (?, ?, 'aktiv', DATE_ADD(NOW(), ${intervalSql(plan?.billing_cycle)}), ?)`,
        [userId, planId, session.subscription || null]
      );
      await conn.query(
        `INSERT INTO payments (user_id, subscription_id, amount, currency, payment_method, status, stripe_ref)
         VALUES (?, ?, ?, ?, 'stripe', 'i_suksesshem', ?)`,
        [userId, result.insertId, amount, currency, session.id]
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// Rinovim abonimi: zgjat renews_at dhe regjistron pagesën
async function handleRenewal(invoice) {
  if (invoice.billing_reason !== 'subscription_cycle') return;
  const subId = invoice.subscription || invoice.parent?.subscription_details?.subscription;
  if (!subId) return;

  const [[sub]] = await db.query(
    `SELECT s.id, s.user_id, p.billing_cycle FROM subscriptions s
     JOIN subscription_plans p ON p.id = s.plan_id WHERE s.stripe_subscription_id = ?`, [subId]
  );
  if (!sub) return;

  const [ins] = await db.query(
    `INSERT IGNORE INTO payments (user_id, subscription_id, amount, currency, payment_method, status, stripe_ref)
     VALUES (?, ?, ?, ?, 'stripe', 'i_suksesshem', ?)`,
    [sub.user_id, sub.id, (invoice.amount_paid || 0) / 100, (invoice.currency || 'eur').toUpperCase(), invoice.id]
  );
  if (ins.affectedRows === 0) return; // tashmë e përpunuar
  await db.query(
    `UPDATE subscriptions SET status = 'aktiv',
       renews_at = DATE_ADD(GREATEST(COALESCE(renews_at, NOW()), NOW()), ${intervalSql(sub.billing_cycle)})
     WHERE id = ?`, [sub.id]
  );
}

// POST /api/payments/webhook — Stripe njofton këtu (body i papërpunuar, montohet para express.json)
router.post('/webhook', async (req, res) => {
  if (!stripe) return res.status(503).send('Stripe not configured');
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object;
        if (session.payment_status === 'paid') await fulfillSession(session);
        break;
      }
      case 'invoice.paid':
        await handleRenewal(event.data.object);
        break;
      case 'customer.subscription.deleted':
        await db.query(
          `UPDATE subscriptions SET status = 'anulluar', canceled_at = NOW() WHERE stripe_subscription_id = ?`,
          [event.data.object.id]
        );
        break;
    }
    res.json({ received: true });
  } catch (err) {
    console.error('Stripe webhook error:', err.message);
    res.status(500).send('Webhook handler failed'); // Stripe e riprovon automatikisht
  }
});

module.exports = router;
