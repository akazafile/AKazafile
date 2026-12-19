import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  applyBulkKeyImport,
  computeAdminMetrics,
  createSignedToken,
  fulfillOrderWithUniqueKey,
  generateId,
  generatePaymentReference,
  hashPassword,
  timingSafeStringEqual,
  toPublicOrderView,
  verifyPassword,
  verifyPaystackSignature,
  verifySignedToken,
} from './src/server/domain';
import { dispatchLicenseKeyEmail, isEmailConfigured } from './src/server/mailer';
import {
  getPaystackKeyMode,
  initializePaystackBankTransfer,
  isPaystackConfigured,
  verifyPaystackTransaction,
} from './src/server/paystack';
import { getStateSnapshot, runAtomicTransaction } from './src/server/store';
import type { Order, PlanId, PublicPlan } from './src/shared/types';
import { isValidPlanId, validateCheckoutInput } from './src/shared/validation';

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function getConfiguredAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE ?? '').trim();
}

function getBaseUrl(req: Request): string {
  const envUrl = (process.env.APP_URL ?? '').trim().replace(/\/$/, '');
  if (envUrl && envUrl.startsWith('http') && envUrl !== 'MY_APP_URL') {
    return envUrl;
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const decoded = verifySignedToken(token, SESSION_SECRET);
  if (!decoded || decoded.role !== 'admin') {
    res.status(401).json({ error: 'Invalid or expired admin session.' });
    return;
  }
  next();
}

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  /**
   * 1. Official Paystack Webhook Handler
   * Mounted BEFORE express.json() so HMAC-SHA512 verifies the exact raw body bytes.
   */
  app.post('/api/webhooks/paystack', express.raw({ type: 'application/json', limit: '1mb' }), async (req: Request, res: Response) => {
    const secretKey = (process.env.PAYSTACK_SECRET_KEY ?? '').trim();
    if (!secretKey) {
      res.status(503).json({ error: 'Paystack secret key is not configured on the server.' });
      return;
    }

    const signature = req.headers['x-paystack-signature'];
    const signatureValue = Array.isArray(signature) ? signature[0] : signature;
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body ?? ''), 'utf8');

    if (!verifyPaystackSignature(rawBody, signatureValue, secretKey)) {
      res.status(401).json({ error: 'Invalid Paystack webhook signature.' });
      return;
    }

    let payload: {
      event?: string;
      data?: {
        reference?: string;
        amount?: number;
        currency?: string;
        status?: string;
        channel?: string;
      };
    };

    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'Malformed webhook JSON payload.' });
      return;
    }

    if (payload.event !== 'charge.success' || payload.data?.status !== 'success' || !payload.data.reference) {
      res.status(200).json({ received: true, ignored: true });
      return;
    }

    const reference = payload.data.reference.trim();
    const paidAmountKobo = typeof payload.data.amount === 'number' ? payload.data.amount : undefined;
    const paidCurrency = typeof payload.data.currency === 'string' ? payload.data.currency : undefined;

    const txResult = await runAtomicTransaction((state) => {
      const result = fulfillOrderWithUniqueKey(state, {
        reference,
        paidAmountKobo,
        paidCurrency,
        deliveryMethod: 'paystack_webhook',
      });

      const statusMap: Record<typeof result.outcome, 'processed' | 'ignored_duplicate' | 'rejected_mismatch' | 'unmatched_order'> = {
        fulfilled: 'processed',
        already_fulfilled: 'ignored_duplicate',
        amount_mismatch: 'rejected_mismatch',
        awaiting_stock: 'processed',
        order_not_found: 'unmatched_order',
      };

      const summaryMap: Record<typeof result.outcome, string> = {
        fulfilled: `Verified payment and assigned unique key to ${reference}.`,
        already_fulfilled: `Ignored duplicate webhook for already-fulfilled order ${reference}.`,
        amount_mismatch: `Rejected fulfillment for ${reference} due to amount or currency mismatch.`,
        awaiting_stock: `Payment verified for ${reference}; awaiting available key stock.`,
        order_not_found: `No matching order found for reference ${reference}.`,
      };

      state.webhookEvents.unshift({
        id: generateId('evt'),
        reference,
        event: payload.event ?? 'charge.success',
        status: statusMap[result.outcome],
        receivedAt: new Date().toISOString(),
        summary: summaryMap[result.outcome],
      });
      if (state.webhookEvents.length > 100) {
        state.webhookEvents.length = 100;
      }

      return {
        outcome: result.outcome,
        orderSnapshot: result.order ? structuredClone(result.order) : null,
        keyCode: result.assignedKey?.code ?? null,
      };
    });

    if (txResult.outcome === 'fulfilled' && txResult.orderSnapshot && txResult.keyCode) {
      const emailRecord = await dispatchLicenseKeyEmail(txResult.orderSnapshot, txResult.keyCode);
      await runAtomicTransaction((state) => {
        const order = state.orders.find((o) => o.reference === reference);
        if (order) {
          order.emailDispatch = emailRecord;
          order.updatedAt = new Date().toISOString();
        }
      });
    }

    res.status(200).json({ received: true, outcome: txResult.outcome });
  });

  app.use(express.json({ limit: '1mb' }));

  /**
   * 2. Public Storefront & Checkout Routes
   */
  app.get('/api/plans', (_req: Request, res: Response) => {
    const state = getStateSnapshot();
    const plans: PublicPlan[] = state.plans.map((plan) => ({
      ...plan,
      availableKeys: state.licenseKeys.filter((k) => k.planId === plan.id && k.status === 'available').length,
    }));

    res.json({
      plans,
      paystackConfigured: isPaystackConfigured(),
      paystackMode: getPaystackKeyMode(),
      supportWhatsapp: (process.env.STORE_SUPPORT_WHATSAPP ?? '').trim() || null,
    });
  });

  app.post('/api/checkout', async (req: Request, res: Response) => {
    const validation = validateCheckoutInput(req.body ?? {});
    if (!validation.valid || !validation.sanitized) {
      res.status(400).json({ error: 'Please check your checkout details.', fieldErrors: validation.errors });
      return;
    }

    const input = validation.sanitized;
    const reference = generatePaymentReference();
    const nowIso = new Date().toISOString();

    // Reserve order draft inside atomic check so we never promise stock that doesn't exist
    const state = getStateSnapshot();
    const plan = state.plans.find((p) => p.id === input.planId);
    if (!plan) {
      res.status(404).json({ error: 'Selected subscription plan not found.' });
      return;
    }

    const availableCount = state.licenseKeys.filter((k) => k.planId === plan.id && k.status === 'available').length;
    if (availableCount === 0) {
      res.status(409).json({ error: `The ${plan.name} is temporarily out of stock. Please try another plan or check back shortly.` });
      return;
    }

    const amountKobo = Math.round(plan.priceNaira * 100);
    const callbackUrl = `${getBaseUrl(req)}/?view=order&reference=${encodeURIComponent(reference)}&email=${encodeURIComponent(input.customerEmail)}`;

    let paystackInit;
    try {
      paystackInit = await initializePaystackBankTransfer({
        email: input.customerEmail,
        amountKobo,
        reference,
        customerName: input.customerName,
        whatsappNumber: input.whatsappNumber,
        planId: plan.id,
        callbackUrl,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to start Paystack Bank Transfer checkout.',
      });
      return;
    }

    const createdOrder = await runAtomicTransaction((db) => {
      const order: Order = {
        id: generateId('ord'),
        reference: paystackInit.reference,
        planId: plan.id,
        planName: plan.name,
        durationLabel: plan.durationLabel,
        amountNaira: plan.priceNaira,
        amountKobo,
        currency: 'NGN',
        customerName: input.customerName,
        customerEmail: input.customerEmail,
        whatsappNumber: input.whatsappNumber,
        paymentMethod: 'bank_transfer',
        status: 'pending',
        paystackMode: paystackInit.mode,
        paystackAuthorizationUrl: paystackInit.authorizationUrl,
        paystackAccessCode: paystackInit.accessCode,
        assignedKeyId: null,
        assignedKeyCode: null,
        deliveryMethod: null,
        deliveryNote: null,
        emailDispatch: null,
        createdAt: nowIso,
        paidAt: null,
        expiresAt: null,
        updatedAt: nowIso,
      };
      db.orders.unshift(order);
      return structuredClone(order);
    });

    res.status(201).json({
      order: toPublicOrderView(createdOrder),
      message: paystackInit.message,
    });
  });

  app.get('/api/orders/:reference', (req: Request, res: Response) => {
    const reference = String(req.params.reference ?? '').trim().toUpperCase();
    const email = String(req.query.email ?? '').trim().toLowerCase();

    if (!reference || !email) {
      res.status(400).json({ error: 'Both payment reference and customer email are required.' });
      return;
    }

    const state = getStateSnapshot();
    const order = state.orders.find(
      (o) => o.reference.toUpperCase() === reference && o.customerEmail.toLowerCase() === email
    );

    if (!order) {
      res.status(404).json({ error: 'No matching order found for that reference and email address.' });
      return;
    }

    res.json({ order: toPublicOrderView(order) });
  });

  /**
   * Server-side Paystack transaction verification endpoint.
   * Calls Paystack's official API directly; NEVER trusts client assertions or screenshots.
   */
  app.post('/api/orders/:reference/verify', async (req: Request, res: Response) => {
    const reference = String(req.params.reference ?? '').trim().toUpperCase();
    const email = String(req.body?.email ?? '').trim().toLowerCase();

    if (!reference || !email) {
      res.status(400).json({ error: 'Both payment reference and email address are required.' });
      return;
    }

    const snapshot = getStateSnapshot();
    const existingOrder = snapshot.orders.find(
      (o) => o.reference.toUpperCase() === reference && o.customerEmail.toLowerCase() === email
    );

    if (!existingOrder) {
      res.status(404).json({ error: 'No matching order found for that reference and email.' });
      return;
    }

    if (existingOrder.status === 'paid' && existingOrder.assignedKeyCode) {
      res.json({
        verified: true,
        order: toPublicOrderView(existingOrder),
        message: 'Payment already verified and license key delivered.',
      });
      return;
    }

    const verification = await verifyPaystackTransaction(existingOrder.reference);
    if (!verification.verified) {
      res.json({
        verified: false,
        status: verification.status,
        order: toPublicOrderView(existingOrder),
        message: verification.message,
      });
      return;
    }

    const txResult = await runAtomicTransaction((state) => {
      const result = fulfillOrderWithUniqueKey(state, {
        reference: existingOrder.reference,
        paidAmountKobo: verification.amountKobo,
        paidCurrency: verification.currency,
        deliveryMethod: 'paystack_verify',
      });
      return {
        outcome: result.outcome,
        orderSnapshot: result.order ? structuredClone(result.order) : null,
        keyCode: result.assignedKey?.code ?? null,
      };
    });

    if (txResult.outcome === 'fulfilled' && txResult.orderSnapshot && txResult.keyCode) {
      const emailRecord = await dispatchLicenseKeyEmail(txResult.orderSnapshot, txResult.keyCode);
      const updatedOrder = await runAtomicTransaction((state) => {
        const order = state.orders.find((o) => o.reference === existingOrder.reference);
        if (order) {
          order.emailDispatch = emailRecord;
          order.updatedAt = new Date().toISOString();
          return structuredClone(order);
        }
        return txResult.orderSnapshot;
      });
      res.json({
        verified: true,
        order: toPublicOrderView(updatedOrder as Order),
        message: 'Payment confirmed via Paystack. Your unique license key is now unlocked.',
      });
      return;
    }

    res.json({
      verified: txResult.outcome === 'already_fulfilled',
      order: txResult.orderSnapshot ? toPublicOrderView(txResult.orderSnapshot) : toPublicOrderView(existingOrder),
      message:
        txResult.outcome === 'awaiting_stock'
          ? 'Payment verified, but stock for this plan is temporarily depleted. Our team will deliver your key shortly.'
          : txResult.outcome === 'amount_mismatch'
            ? 'Payment amount did not match your order total. No key was released.'
            : 'Payment check completed.',
    });
  });

  /**
   * 3. Secure Admin Auth & Dashboard Routes
   */
  app.get('/api/admin/auth/status', (_req: Request, res: Response) => {
    const envPasscode = getConfiguredAdminPasscode();
    const state = getStateSnapshot();
    const claimed = Boolean(state.adminCredential);
    res.json({
      configuredByEnv: Boolean(envPasscode),
      claimed,
      requiresSetup: !envPasscode && !claimed,
    });
  });

  app.post('/api/admin/auth/setup', async (req: Request, res: Response) => {
    if (getConfiguredAdminPasscode()) {
      res.status(409).json({ error: 'Admin passcode is managed by environment secrets.' });
      return;
    }

    const password = String(req.body?.password ?? '');
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Choose an admin password between 8 and 128 characters.' });
      return;
    }

    const claimed = await runAtomicTransaction((state) => {
      if (state.adminCredential) {
        return false;
      }
      const { hash, salt } = hashPassword(password);
      state.adminCredential = {
        passwordHash: hash,
        salt,
        claimedAt: new Date().toISOString(),
      };
      return true;
    });

    if (!claimed) {
      res.status(409).json({ error: 'Admin password has already been claimed. Please sign in.' });
      return;
    }

    const token = createSignedToken({ role: 'admin' }, SESSION_SECRET);
    res.status(201).json({ token, message: 'Admin password saved securely.' });
  });

  app.post('/api/admin/auth/login', (req: Request, res: Response) => {
    const password = String(req.body?.password ?? '');
    if (!password) {
      res.status(400).json({ error: 'Enter your admin password.' });
      return;
    }

    const envPasscode = getConfiguredAdminPasscode();
    if (envPasscode) {
      if (!timingSafeStringEqual(password, envPasscode)) {
        res.status(401).json({ error: 'Invalid admin password.' });
        return;
      }
      const token = createSignedToken({ role: 'admin' }, SESSION_SECRET);
      res.json({ token });
      return;
    }

    const state = getStateSnapshot();
    if (!state.adminCredential) {
      res.status(409).json({ error: 'No admin password has been set yet. Complete first-run setup first.' });
      return;
    }

    if (!verifyPassword(password, state.adminCredential.passwordHash, state.adminCredential.salt)) {
      res.status(401).json({ error: 'Invalid admin password.' });
      return;
    }

    const token = createSignedToken({ role: 'admin' }, SESSION_SECRET);
    res.json({ token });
  });

  app.get('/api/admin/overview', requireAdmin, (_req: Request, res: Response) => {
    const state = getStateSnapshot();
    const summary = computeAdminMetrics(state, {
      paystackConfigured: isPaystackConfigured(),
      paystackMode: getPaystackKeyMode(),
      emailConfigured: isEmailConfigured(),
    });

    res.json({
      summary,
      plans: state.plans,
      orders: state.orders,
      licenseKeys: [...state.licenseKeys].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      webhookEvents: state.webhookEvents,
    });
  });

  app.post('/api/admin/keys', requireAdmin, async (req: Request, res: Response) => {
    const planId = req.body?.planId;
    const code = String(req.body?.code ?? '').trim();

    if (!isValidPlanId(planId)) {
      res.status(400).json({ error: 'Select a valid plan (Daily, Weekly, or Monthly).' });
      return;
    }
    if (code.length < 4 || code.length > 128) {
      res.status(400).json({ error: 'License key must be between 4 and 128 characters.' });
      return;
    }

    const result = await runAtomicTransaction((state) => applyBulkKeyImport(state, planId, code));
    if (result.added.length === 0) {
      res.status(409).json({ error: 'That license key already exists in your inventory.' });
      return;
    }

    res.status(201).json({ key: result.added[0], addedCount: 1 });
  });

  app.post('/api/admin/keys/bulk', requireAdmin, async (req: Request, res: Response) => {
    const planId = req.body?.planId;
    const rawKeys = String(req.body?.rawKeys ?? '');

    if (!isValidPlanId(planId)) {
      res.status(400).json({ error: 'Select a valid plan (Daily, Weekly, or Monthly).' });
      return;
    }
    if (!rawKeys.trim()) {
      res.status(400).json({ error: 'Paste at least one license key (one per line or comma-separated).' });
      return;
    }

    const result = await runAtomicTransaction((state) => applyBulkKeyImport(state, planId, rawKeys));
    res.status(201).json({
      addedCount: result.added.length,
      skippedDuplicates: result.skippedDuplicates,
      keys: result.added,
    });
  });

  app.delete('/api/admin/keys/:id', requireAdmin, async (req: Request, res: Response) => {
    const keyId = String(req.params.id ?? '').trim();
    const outcome = await runAtomicTransaction((state) => {
      const idx = state.licenseKeys.findIndex((k) => k.id === keyId);
      if (idx === -1) return 'not_found';
      if (state.licenseKeys[idx].status === 'sold') return 'sold';
      state.licenseKeys.splice(idx, 1);
      return 'deleted';
    });

    if (outcome === 'not_found') {
      res.status(404).json({ error: 'License key not found.' });
      return;
    }
    if (outcome === 'sold') {
      res.status(409).json({ error: 'Sold license keys cannot be deleted to preserve the order audit trail.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/admin/orders/:id/deliver', requireAdmin, async (req: Request, res: Response) => {
    const orderId = String(req.params.id ?? '').trim();
    const note = String(req.body?.note ?? '').trim().slice(0, 240);

    const txResult = await runAtomicTransaction((state) => {
      const order = state.orders.find((o) => o.id === orderId);
      if (!order) {
        return { outcome: 'order_not_found' as const, orderSnapshot: null, keyCode: null };
      }
      const result = fulfillOrderWithUniqueKey(state, {
        reference: order.reference,
        deliveryMethod: 'manual_admin',
        deliveryNote: note || 'Manually delivered by admin after verification.',
      });
      return {
        outcome: result.outcome,
        orderSnapshot: result.order ? structuredClone(result.order) : null,
        keyCode: result.assignedKey?.code ?? null,
      };
    });

    if (txResult.outcome === 'order_not_found') {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (txResult.outcome === 'already_fulfilled') {
      res.status(409).json({ error: 'This order already has a unique license key delivered.' });
      return;
    }
    if (txResult.outcome === 'awaiting_stock') {
      res.status(409).json({ error: 'No available license keys remain for this plan. Upload stock first.' });
      return;
    }

    if (txResult.orderSnapshot && txResult.keyCode) {
      const emailRecord = await dispatchLicenseKeyEmail(txResult.orderSnapshot, txResult.keyCode);
      const updated = await runAtomicTransaction((state) => {
        const order = state.orders.find((o) => o.id === orderId);
        if (order) {
          order.emailDispatch = emailRecord;
          order.updatedAt = new Date().toISOString();
          return structuredClone(order);
        }
        return txResult.orderSnapshot;
      });
      res.json({ order: updated, assignedKeyCode: txResult.keyCode });
      return;
    }

    res.status(500).json({ error: 'Unable to complete manual delivery.' });
  });

  app.patch('/api/admin/plans/:id', requireAdmin, async (req: Request, res: Response) => {
    const planId = req.params.id;
    if (!isValidPlanId(planId)) {
      res.status(400).json({ error: 'Invalid plan ID.' });
      return;
    }

    const priceNaira = Number(req.body?.priceNaira);
    if (!Number.isFinite(priceNaira) || priceNaira < 100 || priceNaira > 10000000) {
      res.status(400).json({ error: 'Price must be a valid amount between ₦100 and ₦10,000,000.' });
      return;
    }

    const description =
      typeof req.body?.description === 'string' && req.body.description.trim().length > 0
        ? req.body.description.trim().slice(0, 220)
        : undefined;

    const updatedPlan = await runAtomicTransaction((state) => {
      const plan = state.plans.find((p) => p.id === (planId as PlanId));
      if (!plan) return null;
      plan.priceNaira = Math.round(priceNaira);
      if (description) {
        plan.description = description;
      }
      plan.updatedAt = new Date().toISOString();
      return structuredClone(plan);
    });

    if (!updatedPlan) {
      res.status(404).json({ error: 'Plan not found.' });
      return;
    }

    res.json({ plan: updatedPlan });
  });

  // Catch unknown /api routes cleanly
  app.all(/^\/api(\/.*)?$/, (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Mount Vite middleware in development, static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AK File server listening on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start AK File server:', err);
  process.exit(1);
});
