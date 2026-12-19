import type { EmailDispatchRecord, Order } from '../shared/types';
import { buildOrderConfirmationMessage, formatNaira } from '../shared/validation';

export function isEmailConfigured(): boolean {
  return Boolean((process.env.RESEND_API_KEY ?? '').trim() && (process.env.EMAIL_FROM ?? '').trim());
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function dispatchLicenseKeyEmail(order: Order, licenseKey: string): Promise<EmailDispatchRecord> {
  const sentAt = new Date().toISOString();
  const subject = `Your AK File ${order.planName} License Key (${order.reference})`;
  const confirmationMessage = buildOrderConfirmationMessage({
    customerName: order.customerName,
    planName: order.planName,
    durationLabel: order.durationLabel,
    reference: order.reference,
    amountNaira: order.amountNaira,
    licenseKey,
  });

  const apiKey = (process.env.RESEND_API_KEY ?? '').trim();
  const from = (process.env.EMAIL_FROM ?? '').trim();

  if (!apiKey || !from) {
    return {
      status: 'queued_no_provider',
      recipient: order.customerEmail,
      subject,
      confirmationMessage,
      sentAt,
      providerMessage: 'Add RESEND_API_KEY and EMAIL_FROM in Settings → Secrets for live SMTP/email sending.',
    };
  }

  try {
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:#070B12; color:#F8FAFC; padding:32px; border-radius:12px;">
        <h2 style="margin:0 0 8px; color:#F59E0B;">AK File — Payment Confirmed</h2>
        <p style="margin:0 0 18px; color:#CBD5E1;">Hi ${escapeHtml(order.customerName)}, thank you for your purchase.</p>
        <div style="background:#111A29; border:1px solid #1E293B; border-radius:8px; padding:16px; margin-bottom:20px;">
          <p style="margin:0 0 6px; font-size:13px; color:#94A3B8;">Plan: <strong style="color:#F8FAFC;">${escapeHtml(order.planName)} (${escapeHtml(order.durationLabel)})</strong></p>
          <p style="margin:0 0 6px; font-size:13px; color:#94A3B8;">Amount Paid: <strong style="color:#F8FAFC;">${escapeHtml(formatNaira(order.amountNaira))}</strong></p>
          <p style="margin:0 0 12px; font-size:13px; color:#94A3B8;">Reference: <strong style="color:#F8FAFC;">${escapeHtml(order.reference)}</strong></p>
          <div style="background:#070B12; border:1px dashed #38BDF8; padding:12px; border-radius:6px; font-family:monospace; font-size:18px; color:#38BDF8; letter-spacing:1px;">
            ${escapeHtml(licenseKey)}
          </div>
        </div>
        <p style="margin:0; font-size:13px; color:#94A3B8;">This license key is unique to your order. Keep it private.</p>
      </div>
    `;

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [order.customerEmail],
        subject,
        text: confirmationMessage,
        html,
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => 'Email provider rejected request');
      return {
        status: 'failed',
        recipient: order.customerEmail,
        subject,
        confirmationMessage,
        sentAt,
        providerMessage: errText.slice(0, 200),
      };
    }

    return {
      status: 'sent',
      recipient: order.customerEmail,
      subject,
      confirmationMessage,
      sentAt,
    };
  } catch (err) {
    return {
      status: 'failed',
      recipient: order.customerEmail,
      subject,
      confirmationMessage,
      sentAt,
      providerMessage: err instanceof Error ? err.message : 'Email delivery error',
    };
  }
}
