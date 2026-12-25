const nodemailer = require('nodemailer');
const { getDb, getAllSettings, logAudit } = require('../db');
const { formatDate, formatIndianCurrency } = require('../utils/indianFormat');
const { ensureReceiptPdfOnDisk } = require('./pdfService');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function buildTransporter(settings) {
  const host = String(settings.smtp_host || '').trim();
  const port = Number(settings.smtp_port) || 587;
  const secure = settings.smtp_secure === 'true' || settings.smtp_secure === true || port === 465;
  const user = String(settings.smtp_user || '').trim();
  let pass = String(settings.smtp_pass || '');

  if (!host) {
    throw new Error('SMTP host is not configured in Settings');
  }

  const isLocalHost = host === '127.0.0.1' || host === 'localhost';
  if (!isLocalHost && (!user || !pass)) {
    throw new Error(
      'Sender email & password are not configured. Go to Settings → Email / SMTP Configuration, enter your Gmail address and 16-character Google App Password, and save.'
    );
  }

  // Google App Passwords are displayed with spaces (xxxx xxxx xxxx xxxx); strip spaces automatically for Gmail
  if (host.toLowerCase().includes('gmail.com')) {
    pass = pass.replace(/\s+/g, '');
  }

  const options = {
    host,
    port,
    secure,
    tls: {
      rejectUnauthorized: settings.smtp_reject_unauthorized === 'false' ? false : undefined,
    },
  };

  if (user || pass) {
    options.auth = { user, pass };
  }

  return nodemailer.createTransport(options);
}

function formatSmtpError(err) {
  const msg = String(err?.message || 'SMTP send failed');
  if (msg.includes('530-5.7.0') || msg.includes('535-5.7.8') || msg.includes('Invalid login') || msg.includes('Username and Password not accepted')) {
    return 'Gmail authentication failed. Enable 2-Step Verification on your Google Account and enter a 16-character Google App Password (not your normal Gmail password) in Settings.';
  }
  return msg;
}

async function verifySmtpConnection(settingsOverride = null) {
  const saved = getAllSettings();
  const merged = settingsOverride
    ? {
        ...saved,
        ...settingsOverride,
        smtp_pass: settingsOverride.smtp_pass ? settingsOverride.smtp_pass : saved.smtp_pass,
      }
    : saved;

  try {
    const transporter = buildTransporter(merged);
    await transporter.verify();
    return { ok: true, host: merged.smtp_host, port: Number(merged.smtp_port) || 587 };
  } catch (err) {
    throw new Error(formatSmtpError(err));
  }
}

function resolveSubject(template, receipt) {
  const base = String(template || 'Management of the month').trim() || 'Management of the month';
  return base
    .replace(/\{period\}/gi, receipt.period_label || '')
    .replace(/\{flat\}/gi, receipt.flat_number || '')
    .replace(/\{receipt\}/gi, receipt.receipt_number || '');
}

async function sendWithTransporter({ transporter, receipt, overrideEmail, subjectTemplate, settings, actor }) {
  const db = getDb();
  const flatRow = db
    .prepare('SELECT id, email FROM flats WHERE LOWER(flat_number) = LOWER(?)')
    .get(receipt.flat_number);

  const emailTo = String(overrideEmail !== undefined ? overrideEmail : (receipt.email_to || flatRow?.email || '')).trim();
  const subject = resolveSubject(subjectTemplate || settings.email_subject_template, receipt);

  if (!emailTo || !EMAIL_RE.test(emailTo)) {
    const errMsg = !emailTo ? 'No email ID provided for this flat' : `Invalid email ID "${emailTo}"`;
    db.prepare(
      'UPDATE receipts SET email_to = ?, email_status = ?, email_error = ? WHERE id = ?'
    ).run(emailTo, 'FAILED', errMsg, receipt.id);

    logAudit(db, {
      entityType: 'receipt',
      entityId: receipt.id,
      action: 'EMAIL_FAILED',
      summary: `Email skipped/failed for Receipt #${receipt.receipt_number} (Flat ${receipt.flat_number}): ${errMsg}`,
      actor,
    });

    return {
      receiptId: receipt.id,
      receiptNumber: receipt.receipt_number,
      flatNumber: receipt.flat_number,
      ownerName: receipt.owner_name,
      emailTo,
      status: 'FAILED',
      sentAt: '',
      error: errMsg,
    };
  }

  // Persist email onto flat if flat had no email stored yet
  if (flatRow && !flatRow.email) {
    db.prepare('UPDATE flats SET email = ?, updated_at = ? WHERE id = ?').run(
      emailTo,
      new Date().toISOString(),
      flatRow.id
    );
  }

  try {
    const ensured = await ensureReceiptPdfOnDisk(receipt, settings);
    const fromName = String(settings.smtp_from_name || settings.society_name || 'Shantam Nirvanta Tower-C').trim();
    const fromAddr = String(settings.smtp_user || 'noreply@shantamnirvanta.local').trim();
    const amountFormatted = formatIndianCurrency(receipt.amount, settings.currency_format || 'INR');
    const dateFormatted = formatDate(receipt.payment_date, settings.date_format || 'DD/MM/YYYY');

    await transporter.sendMail({
      from: `"${fromName.replace(/"/g, '')}" <${fromAddr}>`,
      to: emailTo,
      subject,
      text: [
        `Dear ${receipt.owner_name},`,
        '',
        `Please find attached your maintenance payment receipt for ${receipt.period_label}.`,
        '',
        `Society: ${settings.society_name} (${settings.tower_name})`,
        `Receipt No.: ${receipt.receipt_number}`,
        `Flat No.: ${receipt.flat_number}`,
        `Date: ${dateFormatted}`,
        `Purpose: ${receipt.payment_purpose}`,
        `Amount: ${amountFormatted} (${receipt.amount_in_words})`,
        `Payment Mode: ${receipt.payment_mode}`,
        receipt.transaction_ref ? `Reference No.: ${receipt.transaction_ref}` : '',
        '',
        'Thank you,',
        `${settings.signatory_designation || 'Treasurer'}`,
        `${settings.society_name}`,
      ]
        .filter(Boolean)
        .join('\n'),
      html: `
        <div style="font-family: Arial, sans-serif; color: #1f2937; max-width: 600px; line-height: 1.5;">
          <div style="background: linear-gradient(90deg, #d81b73, #9c165c); color: #ffffff; padding: 14px 20px; border-radius: 10px 10px 0 0;">
            <strong style="font-size: 16px;">${settings.society_name} (${settings.tower_name})</strong>
          </div>
          <div style="border: 1px solid #f3c4dc; border-top: none; padding: 20px; border-radius: 0 0 10px 10px;">
            <p>Dear <strong>${receipt.owner_name}</strong>,</p>
            <p>Please find attached your official payment receipt for <strong>${receipt.period_label}</strong>.</p>
            <table style="width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 14px;">
              <tr><td style="padding: 6px 0; color: #6b7280;">Receipt No.</td><td style="padding: 6px 0; font-weight: bold;">#${receipt.receipt_number}</td></tr>
              <tr><td style="padding: 6px 0; color: #6b7280;">Flat No.</td><td style="padding: 6px 0; font-weight: bold;">${receipt.flat_number}</td></tr>
              <tr><td style="padding: 6px 0; color: #6b7280;">Payment Date</td><td style="padding: 6px 0;">${dateFormatted}</td></tr>
              <tr><td style="padding: 6px 0; color: #6b7280;">Purpose</td><td style="padding: 6px 0;">${receipt.payment_purpose}</td></tr>
              <tr><td style="padding: 6px 0; color: #6b7280;">Amount</td><td style="padding: 6px 0; font-weight: bold; color: #be185d;">${amountFormatted}</td></tr>
              <tr><td style="padding: 6px 0; color: #6b7280;">Payment Mode</td><td style="padding: 6px 0;">${receipt.payment_mode}${receipt.transaction_ref ? ` (${receipt.transaction_ref})` : ''}</td></tr>
            </table>
            <p style="margin-top: 16px;">Thank you,<br/><strong>${settings.signatory_designation || 'Treasurer'}</strong><br/>${settings.society_name}</p>
          </div>
        </div>
      `,
      attachments: [
        {
          filename: ensured.filename,
          content: ensured.buffer,
          contentType: 'application/pdf',
        },
      ],
    });

    const sentAt = new Date().toISOString();
    db.prepare(
      'UPDATE receipts SET email_to = ?, email_status = ?, email_sent_at = ?, email_error = ? WHERE id = ?'
    ).run(emailTo, 'SENT', sentAt, '', receipt.id);

    logAudit(db, {
      entityType: 'receipt',
      entityId: receipt.id,
      action: 'EMAIL_SENT',
      summary: `Sent Receipt #${receipt.receipt_number} (Flat ${receipt.flat_number}) to ${emailTo} with subject "${subject}"`,
      actor,
    });

    return {
      receiptId: receipt.id,
      receiptNumber: receipt.receipt_number,
      flatNumber: receipt.flat_number,
      ownerName: receipt.owner_name,
      emailTo,
      status: 'SENT',
      sentAt,
      error: '',
    };
  } catch (err) {
    const errMsg = formatSmtpError(err);
    db.prepare(
      'UPDATE receipts SET email_to = ?, email_status = ?, email_error = ? WHERE id = ?'
    ).run(emailTo, 'FAILED', errMsg, receipt.id);

    logAudit(db, {
      entityType: 'receipt',
      entityId: receipt.id,
      action: 'EMAIL_FAILED',
      summary: `Failed to send Receipt #${receipt.receipt_number} to ${emailTo}: ${errMsg}`,
      actor,
    });

    return {
      receiptId: receipt.id,
      receiptNumber: receipt.receipt_number,
      flatNumber: receipt.flat_number,
      ownerName: receipt.owner_name,
      emailTo,
      status: 'FAILED',
      sentAt: '',
      error: errMsg,
    };
  }
}

async function sendBulkReceiptEmails({ items = [], subject, actor = 'admin' }) {
  const db = getDb();
  const settings = getAllSettings(db);

  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error('No receipts selected to send');
    err.statusCode = 400;
    throw err;
  }

  let transporter;
  let configError = '';
  try {
    transporter = buildTransporter(settings);
  } catch (err) {
    configError = err.message;
  }

  const results = [];
  for (const item of items) {
    const receiptId = Number(item.receiptId || item.id);
    const receipt = db.prepare('SELECT * FROM receipts WHERE id = ?').get(receiptId);
    if (!receipt) continue;

    if (configError) {
      const flatRow = db
        .prepare('SELECT email FROM flats WHERE LOWER(flat_number) = LOWER(?)')
        .get(receipt.flat_number);
      const emailTo = String(item.email !== undefined ? item.email : (receipt.email_to || flatRow?.email || '')).trim();
      db.prepare('UPDATE receipts SET email_to = ?, email_status = ?, email_error = ? WHERE id = ?').run(
        emailTo,
        'FAILED',
        configError,
        receipt.id
      );
      results.push({
        receiptId: receipt.id,
        receiptNumber: receipt.receipt_number,
        flatNumber: receipt.flat_number,
        ownerName: receipt.owner_name,
        emailTo,
        status: 'FAILED',
        sentAt: '',
        error: configError,
      });
      continue;
    }

    const res = await sendWithTransporter({
      transporter,
      receipt,
      overrideEmail: item.email,
      subjectTemplate: subject,
      settings,
      actor,
    });
    results.push(res);
  }

  const sent = results.filter((r) => r.status === 'SENT').length;
  const failed = results.length - sent;

  return {
    summary: { total: results.length, sent, failed },
    results,
  };
}

module.exports = {
  verifySmtpConnection,
  sendBulkReceiptEmails,
  resolveSubject,
};
