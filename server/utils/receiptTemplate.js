const { formatDate, formatIndianCurrency } = require('./indianFormat');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildDefaultLogoSvg(towerName) {
  const safeTower = escapeHtml(towerName || 'Tower-C');
  return `
  <svg viewBox="0 0 180 180" width="114" height="114" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#f23b90"/>
        <stop offset="55%" stop-color="#db1e75"/>
        <stop offset="100%" stop-color="#b5125d"/>
      </linearGradient>
      <linearGradient id="ribbonGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#c41465"/>
        <stop offset="50%" stop-color="#ec2682"/>
        <stop offset="100%" stop-color="#c41465"/>
      </linearGradient>
    </defs>
    <!-- Outer magenta circle -->
    <circle cx="90" cy="84" r="74" fill="url(#ringGrad)" />
    <!-- Subtle decorative petals in outer pink ring -->
    <g fill="#f99bc6" opacity="0.72">
      <ellipse cx="64" cy="24" rx="5" ry="2.6" transform="rotate(-35 64 24)"/>
      <ellipse cx="75" cy="19" rx="5" ry="2.5" transform="rotate(-15 75 19)"/>
      <ellipse cx="90" cy="17" rx="5" ry="2.5"/>
      <ellipse cx="105" cy="19" rx="5" ry="2.5" transform="rotate(15 105 19)"/>
      <ellipse cx="116" cy="24" rx="5" ry="2.6" transform="rotate(35 116 24)"/>
      <path d="M52 38 Q70 25 90 25 Q110 25 128 38" fill="none" stroke="#f9a8ce" stroke-width="1.4"/>
    </g>
    <!-- Inner white badge -->
    <circle cx="90" cy="84" r="57" fill="#ffffff" stroke="#f8bbd8" stroke-width="2"/>
    <!-- Small green leaf mark above shantam -->
    <path d="M58 63 C58 56, 65 55, 67 61 C63 63, 60 64, 58 63 Z" fill="#4aa64d"/>
    <path d="M117 61 C119 56, 125 57, 125 63 C121 63, 119 63, 117 61 Z" fill="#e91e78"/>
    <!-- Brand text -->
    <text x="91" y="70" text-anchor="middle" font-family="Georgia, serif" font-size="13.5" font-weight="bold" fill="#4a1244">shantam</text>
    <text x="90" y="92" text-anchor="middle" font-family="Georgia, serif" font-size="23" font-weight="bold" fill="#6b104e" letter-spacing="-0.3">Nirvanta</text>
    <text x="90" y="106" text-anchor="middle" font-family="Arial, sans-serif" font-size="6.8" font-weight="bold" fill="#4a1244" letter-spacing="0.4">1 &amp; 2 BHK PREMIUM FLATS</text>
    <!-- Ribbon ends -->
    <path d="M22 128 L44 128 L44 148 L22 148 L30 138 Z" fill="#b3135c"/>
    <path d="M158 128 L136 128 L136 148 L158 148 L150 138 Z" fill="#b3135c"/>
    <!-- Curved Tower Ribbon -->
    <path d="M32 123 Q90 138 148 123 L144 147 Q90 160 36 147 Z" fill="url(#ribbonGrad)" stroke="#ffffff" stroke-width="1.5"/>
    <text x="90" y="143" text-anchor="middle" font-family="Georgia, serif" font-size="15.5" font-weight="bold" fill="#ffffff" letter-spacing="0.4">${safeTower}</text>
  </svg>`;
}

function buildBuildingsSvg() {
  return `
  <svg viewBox="0 0 360 105" width="275" height="80" xmlns="http://www.w3.org/2000/svg">
    <!-- Left Tree -->
    <g>
      <path d="M36 94 L36 74 M36 82 L28 75 M36 79 L44 73" stroke="#9e1958" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      <circle cx="36" cy="63" r="14" fill="#f78bc0" opacity="0.88"/>
      <circle cx="24" cy="69" r="10" fill="#f36aa9" opacity="0.85"/>
      <circle cx="48" cy="68" r="10" fill="#fa9ecd" opacity="0.85"/>
      <circle cx="36" cy="54" r="9" fill="#fbc0de" opacity="0.85"/>
    </g>

    <!-- Building 1 (Left tall) -->
    <g transform="translate(76, 16)">
      <rect x="0" y="10" width="38" height="68" rx="1" fill="#ffffff" stroke="#e25295" stroke-width="1.5"/>
      <rect x="2" y="10" width="34" height="5" fill="#e95c9d"/>
      <polygon points="38,10 50,15 50,78 38,78" fill="#f9c2dc" stroke="#e25295" stroke-width="1.2"/>
      ${[0, 1, 2, 3, 4, 5].map((r) =>
        [0, 1, 2].map((c) => `<rect x="${6 + c * 10}" y="${20 + r * 9}" width="6" height="6" fill="#f27bb2" opacity="0.85"/>`).join('')
      ).join('')}
      ${[0, 1, 2, 3, 4, 5].map((r) => `<rect x="42" y="${21 + r * 9}" width="4" height="5" fill="#e55a9a" opacity="0.75"/>`).join('')}
    </g>

    <!-- Building 2 (Middle-left) -->
    <g transform="translate(132, 8)">
      <rect x="0" y="6" width="44" height="80" rx="1" fill="#ffffff" stroke="#df3f89" stroke-width="1.6"/>
      <rect x="0" y="6" width="44" height="6" fill="#df3f89"/>
      <polygon points="44,6 56,12 56,86 44,86" fill="#f8b9d7" stroke="#df3f89" stroke-width="1.2"/>
      ${[0, 1, 2, 3, 4, 5, 6].map((r) =>
        [0, 1, 2, 3].map((c) => `<rect x="${5 + c * 9.5}" y="${17 + r * 9.5}" width="6" height="6" fill="#ed64a4" opacity="0.88"/>`).join('')
      ).join('')}
      ${[0, 1, 2, 3, 4, 5, 6].map((r) => `<rect x="48" y="${18 + r * 9.5}" width="4.5" height="5.5" fill="#df3f89" opacity="0.7"/>`).join('')}
    </g>

    <!-- Building 3 (Middle-right) -->
    <g transform="translate(194, 14)">
      <rect x="0" y="6" width="40" height="74" rx="1" fill="#ffffff" stroke="#e25295" stroke-width="1.5"/>
      <rect x="0" y="6" width="40" height="5" fill="#e95c9d"/>
      <polygon points="40,6 51,12 51,80 40,80" fill="#f9c2dc" stroke="#e25295" stroke-width="1.2"/>
      ${[0, 1, 2, 3, 4, 5].map((r) =>
        [0, 1, 2].map((c) => `<rect x="${6 + c * 10.5}" y="${16 + r * 10}" width="6.5" height="6.5" fill="#f27bb2" opacity="0.85"/>`).join('')
      ).join('')}
    </g>

    <!-- Building 4 (Right smaller) -->
    <g transform="translate(248, 28)">
      <rect x="0" y="4" width="32" height="60" rx="1" fill="#ffffff" stroke="#e566a2" stroke-width="1.4"/>
      <rect x="0" y="4" width="32" height="4" fill="#ec6ea8"/>
      ${[0, 1, 2, 3, 4].map((r) =>
        [0, 1, 2].map((c) => `<rect x="${5 + c * 8.5}" y="${13 + r * 9.5}" width="5.5" height="5.5" fill="#f58ec0" opacity="0.85"/>`).join('')
      ).join('')}
    </g>

    <!-- Right Tree -->
    <g>
      <path d="M312 94 L312 72 M312 81 L305 74 M312 78 L320 72" stroke="#9e1958" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      <circle cx="312" cy="63" r="13" fill="#f78bc0" opacity="0.88"/>
      <circle cx="301" cy="69" r="9" fill="#f36aa9" opacity="0.85"/>
      <circle cx="323" cy="68" r="9" fill="#fa9ecd" opacity="0.85"/>
      <circle cx="312" cy="54" r="8.5" fill="#fbc0de" opacity="0.85"/>
    </g>
  </svg>`;
}

function buildCheckbox(label, checked) {
  const safeLabel = escapeHtml(label);
  return `
    <span class="mode-item">
      <span class="mode-box ${checked ? 'checked' : ''}">
        ${checked ? `<svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 8.5 L6.5 12 L13 4.5" fill="none" stroke="#c21869" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>` : ''}
      </span>
      <span class="mode-label">${safeLabel}</span>
    </span>
  `;
}

function renderReceiptHtml(receipt, settings, options = {}) {
  const { forPdf = true, showRevisedBadge = true } = options;
  const societyName = escapeHtml(settings.society_name || 'Shantam Nirvanta CO OP Housing Service Society Limited');
  const towerName = escapeHtml(settings.tower_name || 'Tower-C');
  const societyAddress = escapeHtml(settings.society_address || 'Near Aditya Edifice, Chaani Side Canal Road, Chhani, Vadodara 391740');
  const regNo = escapeHtml(settings.registration_number || 'CSVADSAHAA202604968');
  const signatoryTitle = 'Authorised Signatory';
  const signatoryDesignation = escapeHtml(settings.signatory_designation || 'Treasurer');
  const signatoryName = escapeHtml(settings.signatory_name || '');

  const dateFormat = settings.date_format || 'DD/MM/YYYY';
  const currencyFormat = settings.currency_format || 'INR';

  const receiptNo = escapeHtml(receipt.receipt_number);
  const formattedDate = escapeHtml(formatDate(receipt.payment_date, dateFormat));
  const receivedFrom = escapeHtml(receipt.owner_name);
  const flatNo = escapeHtml(receipt.flat_number);
  const purpose = escapeHtml(receipt.payment_purpose || 'Maintenance');
  const amountFormatted = escapeHtml(formatIndianCurrency(receipt.amount, currencyFormat));
  const periodLabel = escapeHtml(receipt.period_label);
  const amountWords = escapeHtml(receipt.amount_in_words);
  const mode = String(receipt.payment_mode || 'Online');
  const txRef = escapeHtml(receipt.transaction_ref || '');

  const customLogo = settings.society_logo && settings.society_logo.startsWith('data:image/')
    ? `<img src="${settings.society_logo}" alt="Society Logo" class="custom-logo-img" />`
    : buildDefaultLogoSvg(settings.tower_name || 'Tower-C');

  const customBgStyle = settings.receipt_background && settings.receipt_background.startsWith('data:image/')
    ? `background-image: url('${settings.receipt_background}'); background-size: cover; background-position: center;`
    : '';

  const revisionWatermark = receipt.is_revision && showRevisedBadge
    ? `<div class="revision-pill">REVISED RECEIPT${receipt.revision_reason ? ` — ${escapeHtml(receipt.revision_reason)}` : ''}</div>`
    : '';

  const cardHtml = `
    <div class="receipt-card" style="${customBgStyle}">
      <!-- Top-right pink curved corner accent -->
      <svg class="top-right-corner" viewBox="0 0 90 90" width="66" height="66" xmlns="http://www.w3.org/2000/svg">
        <path d="M18 0 L90 0 L90 72 Q52 54 18 0 Z" fill="#df1d77"/>
        <path d="M40 0 L90 0 L90 50 Q64 38 40 0 Z" fill="#eb3a8e" opacity="0.65"/>
      </svg>

      <!-- Header row -->
      <div class="header-wrap">
        <div class="logo-col">
          ${customLogo}
        </div>
        <div class="title-col">
          <div class="society-name">${societyName}</div>
          <div class="tower-row">
            <span class="pink-rule"></span>
            <span class="tower-pill">${towerName}</span>
            <span class="pink-rule"></span>
          </div>
          <div class="society-address">${societyAddress}</div>
          <div class="reg-row">
            <span class="pink-rule thin"></span>
            <span class="reg-text">Reg. No. ${regNo}</span>
            <span class="pink-rule thin"></span>
          </div>
        </div>
      </div>

      <!-- PAYMENT RECEIPT Banner -->
      <div class="banner-wrap">
        <div class="banner-stripes left">
          <span class="stripe s1"></span>
          <span class="stripe s2"></span>
        </div>
        <div class="banner-pill">
          <span class="banner-icon">
            <svg viewBox="0 0 30 30" width="24" height="24" xmlns="http://www.w3.org/2000/svg">
              <rect x="4" y="3" width="18" height="23" rx="3" fill="none" stroke="#ffffff" stroke-width="2"/>
              <line x1="8" y1="9" x2="18" y2="9" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>
              <line x1="8" y1="13.5" x2="18" y2="13.5" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>
              <line x1="8" y1="18" x2="14" y2="18" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>
              <circle cx="22" cy="22" r="6" fill="#ffffff"/>
              <path d="M19.5 22 L21.3 23.8 L24.7 20.2" fill="none" stroke="#d81b73" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </span>
          <span class="banner-title">PAYMENT RECEIPT</span>
        </div>
        <div class="banner-stripes right">
          <span class="stripe s2"></span>
          <span class="stripe s1"></span>
        </div>
      </div>

      ${revisionWatermark}

      <!-- Main Details Rounded Box -->
      <div class="details-box">
        <!-- Row 1: Receipt No. | Date -->
        <div class="grid-2-row">
          <div class="field-pair left-col">
            <span class="lbl w-left">Receipt No.</span>
            <span class="colon">:</span>
            <span class="val underline">${receiptNo}</span>
          </div>
          <div class="col-sep">|</div>
          <div class="field-pair right-col">
            <span class="lbl w-right">Date (${escapeHtml(dateFormat)})</span>
            <span class="colon">:</span>
            <span class="val underline">${formattedDate}</span>
          </div>
        </div>

        <!-- Row 2: Received from -->
        <div class="single-row">
          <span class="lbl w-left">Received from</span>
          <span class="colon">:</span>
          <span class="val underline wrap-text">${receivedFrom}</span>
        </div>

        <!-- Row 3: Flat No. | Payment purpose -->
        <div class="grid-2-row">
          <div class="field-pair left-col">
            <span class="lbl w-left">Flat No.</span>
            <span class="colon">:</span>
            <span class="val underline">${flatNo}</span>
          </div>
          <div class="col-sep">|</div>
          <div class="field-pair right-col">
            <span class="lbl w-right">Payment purpose</span>
            <span class="colon">:</span>
            <span class="val underline">${purpose}</span>
          </div>
        </div>

        <!-- Row 4: Amount | Payment period -->
        <div class="grid-2-row">
          <div class="field-pair left-col">
            <span class="lbl w-left">Amount (₹)</span>
            <span class="colon">:</span>
            <span class="val underline strong-val">${amountFormatted}</span>
          </div>
          <div class="col-sep">|</div>
          <div class="field-pair right-col">
            <span class="lbl w-right">Payment period <span class="sub-lbl">(Month / Year)</span></span>
            <span class="colon">:</span>
            <span class="val underline">${periodLabel}</span>
          </div>
        </div>

        <!-- Row 5: Amount in words -->
        <div class="single-row">
          <span class="lbl w-left">Amount in words</span>
          <span class="colon">:</span>
          <span class="val underline wrap-text">${amountWords}</span>
        </div>

        <!-- Row 6: Payment mode -->
        <div class="single-row mode-row">
          <span class="lbl w-left">Payment mode</span>
          <span class="colon">:</span>
          <div class="modes-group">
            ${buildCheckbox('Cash', mode === 'Cash')}
            ${buildCheckbox('Cheque', mode === 'Cheque')}
            ${buildCheckbox('Online', mode === 'Online')}
          </div>
        </div>

        <!-- Row 7: Cheque / Transaction Reference No. -->
        <div class="single-row ref-row">
          <span class="lbl w-ref">Cheque / Transaction Reference No.</span>
          <span class="colon">:</span>
          <span class="val underline wrap-text">${txRef}</span>
        </div>
      </div>

      <!-- Bottom Wave & Footer -->
      <div class="footer-area">
        <svg class="bottom-wave-bg" viewBox="0 0 800 110" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0 30 Q200 4 420 34 T800 28 L800 110 L0 110 Z" fill="#f7b7d5" opacity="0.5"/>
          <path d="M0 56 Q230 78 480 48 T800 52 L800 110 L0 110 Z" fill="#f49dc6" opacity="0.55"/>
          <path d="M0 84 Q260 98 540 86 T800 92 L800 110 L0 110 Z" fill="#df1e77"/>
        </svg>

        <div class="footer-content">
          <div class="buildings-wrap">
            ${buildBuildingsSvg()}
          </div>

          <div class="thankyou-wrap">
            <div class="thankyou-text-box">
              <span class="thankyou-script">Thank You</span>
              <svg viewBox="0 0 130 12" width="115" height="10" class="thankyou-swoosh">
                <path d="M4 9 Q65 2 126 5" fill="none" stroke="#c8176b" stroke-width="2" stroke-linecap="round"/>
              </svg>
            </div>
            <svg viewBox="0 0 46 46" width="38" height="38" class="smiley-icon">
              <circle cx="23" cy="23" r="20" fill="#f8a4cb" stroke="#4a1244" stroke-width="2.2"/>
              <circle cx="16.5" cy="18" r="2.2" fill="#4a1244"/>
              <circle cx="29.5" cy="18" r="2.2" fill="#4a1244"/>
              <path d="M14.5 27.5 Q23 35.5 31.5 27.5" fill="none" stroke="#4a1244" stroke-width="2.3" stroke-linecap="round"/>
            </svg>
          </div>

          <div class="signatory-wrap">
            ${signatoryName ? `<div class="signatory-person">${signatoryName}</div>` : '<div class="signatory-spacer"></div>'}
            <div class="signatory-line"></div>
            <div class="signatory-title">${signatoryTitle}</div>
            <div class="signatory-role">${signatoryDesignation}</div>
          </div>
        </div>
      </div>
    </div>
  `;

  if (!forPdf) {
    return `<style>${getReceiptCss()}</style>${cardHtml}`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Receipt ${receiptNo}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 210mm;
      height: 297mm;
      background: #ffffff;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .a4-sheet {
      width: 210mm;
      height: 297mm;
      background: #ffffff;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-start;
      padding: 16mm 10mm 10mm 10mm;
      box-sizing: border-box;
    }
    ${getReceiptCss()}
  </style>
</head>
<body>
  <div class="a4-sheet">
    ${cardHtml}
  </div>
</body>
</html>`;
}

function getReceiptCss() {
  return `
    .receipt-card {
      position: relative;
      width: 190mm;
      min-height: 128mm;
      background: #ffffff;
      border: 3.5px solid #d61c72;
      border-radius: 16px;
      overflow: hidden;
      box-sizing: border-box;
      padding: 10px 14px 0 14px;
      font-family: Georgia, 'Times New Roman', serif;
      color: #4a1244;
      display: flex;
      flex-direction: column;
    }
    .top-right-corner {
      position: absolute;
      top: 0;
      right: 0;
      pointer-events: none;
      z-index: 1;
    }
    .header-wrap {
      position: relative;
      z-index: 2;
      display: flex;
      align-items: center;
      gap: 10px;
      padding-right: 34px;
    }
    .logo-col {
      flex: 0 0 108px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .custom-logo-img {
      width: 96px;
      height: 96px;
      object-fit: contain;
      border-radius: 50%;
      border: 2.5px solid #d61c72;
    }
    .title-col {
      flex: 1;
      text-align: center;
      min-width: 0;
    }
    .society-name {
      font-size: 16.5px;
      font-weight: 700;
      color: #4a1244;
      line-height: 1.2;
      letter-spacing: 0.1px;
    }
    .tower-row {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      margin: 4px auto 3px auto;
      max-width: 82%;
    }
    .pink-rule {
      flex: 1;
      height: 1.5px;
      background: #e1428c;
    }
    .pink-rule.thin {
      height: 1px;
      background: #e676aa;
    }
    .tower-pill {
      display: inline-block;
      background: linear-gradient(90deg, #dc1d76, #ec2d86);
      color: #ffffff;
      font-size: 12.5px;
      font-weight: 700;
      padding: 2px 24px;
      border-radius: 12px;
      letter-spacing: 0.3px;
    }
    .society-address {
      font-size: 10.6px;
      font-weight: 600;
      color: #4a1244;
      margin-top: 2px;
      line-height: 1.25;
    }
    .reg-row {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      margin: 3px auto 0 auto;
      max-width: 92%;
    }
    .reg-text {
      font-size: 11px;
      font-weight: 700;
      color: #4a1244;
      white-space: nowrap;
    }
    .banner-wrap {
      position: relative;
      z-index: 2;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 5px auto 7px auto;
      gap: 6px;
    }
    .banner-stripes {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .banner-stripes .stripe {
      display: inline-block;
      width: 11px;
      height: 22px;
      transform: skewX(-28deg);
    }
    .banner-stripes.right .stripe {
      transform: skewX(28deg);
    }
    .banner-stripes .s1 {
      background: #f6b2d2;
    }
    .banner-stripes .s2 {
      background: #ca176b;
    }
    .banner-pill {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      background: linear-gradient(90deg, #e72680 0%, #cf186d 50%, #e72680 100%);
      color: #ffffff;
      padding: 4px 30px;
      border-radius: 16px;
      min-width: 325px;
      box-shadow: 0 1px 3px rgba(176, 20, 92, 0.2);
    }
    .banner-icon {
      display: flex;
      align-items: center;
    }
    .banner-title {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: 1px;
      color: #ffffff;
    }
    .revision-pill {
      align-self: center;
      background: #fff1f6;
      border: 1px solid #d81b73;
      color: #a31155;
      font-family: Arial, sans-serif;
      font-size: 9px;
      font-weight: 700;
      padding: 2px 10px;
      border-radius: 999px;
      margin-bottom: 4px;
    }
    .details-box {
      position: relative;
      z-index: 2;
      border: 1.4px solid #c94c87;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.96);
      padding: 9px 14px 10px 14px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .grid-2-row {
      display: grid;
      grid-template-columns: 1fr 14px 1.28fr;
      align-items: end;
      column-gap: 4px;
    }
    .col-sep {
      text-align: center;
      color: #6b2663;
      font-family: Arial, sans-serif;
      font-size: 12px;
      padding-bottom: 2px;
    }
    .field-pair, .single-row {
      display: flex;
      align-items: flex-end;
      gap: 6px;
      min-width: 0;
    }
    .lbl {
      font-family: Georgia, 'Times New Roman', serif;
      font-size: 12px;
      font-weight: 700;
      color: #4a1244;
      white-space: nowrap;
      flex-shrink: 0;
      padding-bottom: 2px;
    }
    .lbl.w-left {
      min-width: 118px;
    }
    .lbl.w-right {
      min-width: 198px;
    }
    .lbl.w-ref {
      min-width: 222px;
    }
    .sub-lbl {
      font-size: 9.5px;
      font-weight: 700;
      color: #5b1a54;
    }
    .colon {
      font-weight: 700;
      color: #4a1244;
      flex-shrink: 0;
      padding-bottom: 2px;
    }
    .val {
      flex: 1;
      min-width: 0;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 12px;
      font-weight: 500;
      color: #1f2937;
      padding: 0 4px 2px 4px;
      line-height: 1.28;
    }
    .val.strong-val {
      font-weight: 700;
    }
    .val.underline {
      border-bottom: 1px solid #6b7280;
      min-height: 16px;
    }
    .val.wrap-text {
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .mode-row {
      align-items: center;
      padding-top: 1px;
    }
    .modes-group {
      display: flex;
      align-items: center;
      gap: 22px;
      flex-wrap: wrap;
    }
    .mode-item {
      display: inline-flex;
      align-items: center;
      gap: 7px;
    }
    .mode-box {
      width: 15px;
      height: 15px;
      border: 1.6px solid #5a1853;
      border-radius: 3.5px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: #ffffff;
      box-sizing: border-box;
    }
    .mode-box.checked {
      background: #fde4f0;
      border-color: #c21869;
    }
    .mode-label {
      font-family: Georgia, 'Times New Roman', serif;
      font-size: 12px;
      font-weight: 700;
      color: #4a1244;
    }
    .footer-area {
      position: relative;
      margin: 4px -14px 0 -14px;
      padding: 6px 18px 12px 14px;
      min-height: 82px;
      display: flex;
      align-items: flex-end;
    }
    .bottom-wave-bg {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      width: 100%;
      height: 92px;
      z-index: 1;
      pointer-events: none;
    }
    .footer-content {
      position: relative;
      z-index: 2;
      width: 100%;
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 10px;
    }
    .buildings-wrap {
      flex: 0 0 auto;
      display: flex;
      align-items: flex-end;
      margin-bottom: -8px;
    }
    .thankyou-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      padding-bottom: 18px;
    }
    .thankyou-text-box {
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .thankyou-script {
      font-family: 'Segoe Script', 'Lucida Handwriting', 'Brush Script MT', cursive;
      font-size: 23px;
      font-weight: 500;
      color: #c8176b;
      line-height: 1.05;
    }
    .thankyou-swoosh {
      margin-top: -1px;
    }
    .signatory-wrap {
      text-align: center;
      min-width: 165px;
      padding-bottom: 10px;
      padding-right: 6px;
    }
    .signatory-spacer {
      height: 18px;
    }
    .signatory-person {
      font-family: Arial, sans-serif;
      font-size: 10.5px;
      font-weight: 600;
      color: #374151;
      margin-bottom: 2px;
    }
    .signatory-line {
      border-top: 1px solid #4b5563;
      width: 100%;
      margin-bottom: 4px;
    }
    .signatory-title {
      font-family: Georgia, 'Times New Roman', serif;
      font-size: 13px;
      font-weight: 700;
      color: #3a0b35;
      line-height: 1.15;
    }
    .signatory-role {
      font-family: Georgia, 'Times New Roman', serif;
      font-size: 11px;
      font-weight: 700;
      color: #3a0b35;
      line-height: 1.2;
    }
  `;
}

module.exports = {
  renderReceiptHtml,
  escapeHtml,
};
