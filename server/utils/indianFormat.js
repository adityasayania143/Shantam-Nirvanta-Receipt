const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen'
];

const TENS = [
  '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'
];

function twoDigitsToWords(n) {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  const ten = Math.floor(n / 10);
  const unit = n % 10;
  return unit ? `${TENS[ten]} ${ONES[unit]}` : TENS[ten];
}

function threeDigitsToWords(n) {
  if (n === 0) return '';
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  const parts = [];
  if (hundred > 0) parts.push(`${ONES[hundred]} Hundred`);
  if (rest > 0) parts.push(twoDigitsToWords(rest));
  return parts.join(' ');
}

function integerToIndianWords(num) {
  if (num === 0) return 'Zero';
  let n = Math.floor(Math.abs(num));
  const parts = [];

  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  if (crore > 0) {
    parts.push(`${crore >= 100 ? integerToIndianWords(crore) : twoDigitsToWords(crore)} Crore`);
  }

  const lakh = Math.floor(n / 100000);
  n %= 100000;
  if (lakh > 0) {
    parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  }

  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (thousand > 0) {
    parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  }

  if (n > 0) {
    parts.push(threeDigitsToWords(n));
  }

  return parts.join(' ').trim();
}

function numberToIndianWords(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) return '';
  const rounded = Math.round(num * 100) / 100;
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);

  const rupeeWords = integerToIndianWords(rupees);
  if (paise > 0) {
    const paiseWords = twoDigitsToWords(paise);
    return `Rupees ${rupeeWords} and ${paiseWords} Paise Only`;
  }
  return `Rupees ${rupeeWords} Only`;
}

function formatIndianCurrency(amount, currencyFormat = 'INR') {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '₹0';
  const hasDecimals = Math.abs(num % 1) > 0.001;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(num);
  const symbol = currencyFormat === 'RS' ? 'Rs. ' : '₹';
  return `${symbol}${formatted}`;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function getMonthName(monthNum) {
  const idx = Number(monthNum) - 1;
  return MONTHS[idx] || '';
}

function getPeriodLabel(monthNum, yearNum) {
  const m = getMonthName(monthNum);
  return m ? `${m} ${yearNum}` : `${monthNum}/${yearNum}`;
}

function formatDate(isoDate, format = 'DD/MM/YYYY') {
  if (!isoDate) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate).trim());
  if (!match) return String(isoDate);
  const [, yyyy, mm, dd] = match;
  switch (format) {
    case 'DD-MM-YYYY':
      return `${dd}-${mm}-${yyyy}`;
    case 'YYYY-MM-DD':
      return `${yyyy}-${mm}-${dd}`;
    case 'DD MMM YYYY': {
      const mShort = getMonthName(Number(mm)).slice(0, 3);
      return `${dd} ${mShort} ${yyyy}`;
    }
    case 'DD/MM/YYYY':
    default:
      return `${dd}/${mm}/${yyyy}`;
  }
}

function formatReceiptNumber(numInt) {
  const n = Number(numInt);
  if (!Number.isFinite(n) || n < 0) return '0000';
  return String(Math.floor(n)).padStart(4, '0');
}

module.exports = {
  MONTHS,
  numberToIndianWords,
  formatIndianCurrency,
  getMonthName,
  getPeriodLabel,
  formatDate,
  formatReceiptNumber,
};
