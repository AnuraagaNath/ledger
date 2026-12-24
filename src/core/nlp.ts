import { paise } from './money';
import type { IsoDate, PaymentMethod, TransactionDraft, TransactionType } from './types';

export function matchCategory(text: string, type: Exclude<TransactionType, 'transfer'>): string {
  const low = text.toLowerCase();
  if (type === 'savings') {
    if (/interest/.test(low)) return 'Interest Earned';
    if (/round.?up|spare change|goal/.test(low)) return 'Spare Change / Goal Savings';
    if (/emergency/.test(low)) return 'Emergency Fund';
    if (/\bfd\b|\brd\b|deposit/.test(low)) return 'FD / RD / Deposit';
    if (/withdraw/.test(low)) return 'Savings Withdrawal';
    return 'Auto-Save / Recurring';
  }
  if (type === 'income') {
    if (/salary|payroll|stipend/.test(low)) return 'Salary';
    if (/freelanc|consult/.test(low)) return 'Freelance / Consulting';
    if (/reimburs/.test(low)) return 'Reimbursement';
    if (/refund|cashback|reward/.test(low)) return 'Refund / Cashback';
    if (/rent/.test(low)) return 'Rental Income';
    if (/dividend|interest/.test(low)) return 'Dividend / Interest';
    return 'Other Income';
  }
  if (/appliance\w*\s*rent|furniture\s*rent|payrentz|rentickle|rentomojo|furlenco/.test(low))
    return 'Appliances Rent';
  if (/house rent|\brent\b|landlord/.test(low)) return 'House Rent';
  if (/\blent\b|loan to|gave loan/.test(low)) return 'Loans Given to People';
  if (/bill split|split with/.test(low)) return 'Bill Splits & Reimbursements';
  if (/pocket money|cash handout/.test(low)) return 'Cash Handouts / Pocket Money';
  if (/sent to|transferred to|transfer to|paid to friend|sent money|upi to/.test(low))
    return 'Sent to Friends / Family';
  if (/donat\w*|charity|ngo/.test(low)) return 'Donations & NGOs';
  if (/temple|church|mosque|offering|daan|zakat/.test(low)) return 'Religious Offerings';
  if (/\btip\b|tipped/.test(low)) return 'Tips & Appreciation';
  if (/wedding|marriage|function/.test(low)) return 'Weddings & Functions';
  if (/festival|puja|diwali|holi|navratri|eid|christmas/.test(low)) return 'Festivals & Puja';
  if (/hangout|party|parties/.test(low)) return 'Friends Hangouts & Parties';
  if (/courier|dtdc|bluedart|delhivery|shipping/.test(low)) return 'Courier & Shipping';
  if (/print\w*|photocopy|xerox/.test(low)) return 'Printing & Photocopy';
  if (/fine\b|penalt\w*|challan/.test(low)) return 'Penalties & Fines';
  if (/netflix|prime video|hotstar|disney|sonyliv|zee5|jiocinema|\bott\b/.test(low))
    return 'OTT Video (Netflix/Prime/Hotstar)';
  if (/spotify|apple music|youtube music|wynk|gaana|audible/.test(low))
    return 'Music (Spotify/Apple Music)';
  if (/icloud|google one|dropbox|cloud/.test(low)) return 'Cloud Storage (iCloud/Google One)';
  if (/openai|chatgpt|claude|adobe|microsoft|notion|canva|software/.test(low))
    return 'Software & AI Tools';
  if (/swiggy|zomato|dominos|pizza|kfc|mcdonald|burger|subway|box8/.test(low))
    return 'Food Delivery (Swiggy/Zomato)';
  if (/blinkit|zepto|instamart|dunzo|bigbasket|bbdaily/.test(low))
    return 'Quick Commerce (Blinkit/Zepto)';
  if (/coffee|tea|chai|cafe|starbucks|third wave|darshini/.test(low)) return 'Coffee / Tea & Cafes';
  if (/dmart|reliance smart|lulu|supermarket|grocer|kirana|provision/.test(low))
    return 'Groceries & Supermarket';
  if (/restaurant|dinner|lunch|breakfast|biryani|dining|dhaba|bistro/.test(low))
    return 'Restaurants & Dining Out';
  if (/metro|local train|\bbus\b|bmtc|bmrcl/.test(low)) return 'Metro / Local Train / Bus';
  if (/uber|ola\b|rapido|namma yatri|\bauto\b|\bcab\b|taxi/.test(low))
    return 'Cab / Auto (Uber/Ola/Rapido)';
  if (/petrol|diesel|fuel|hpcl|bpcl|iocl|shell/.test(low)) return 'Petrol / Diesel';
  if (/airtel|jio|vodafone|bsnl|mobile|recharge|postpaid/.test(low))
    return 'Mobile Recharge / Postpaid';
  if (/pharma|medicine|apollo|medplus|1mg|netmeds|chemist/.test(low)) return 'Medicines & Pharmacy';
  if (/cloth|apparel|shirt|pant|jeans|myntra|ajio|zudio|zara|westside/.test(low))
    return 'Clothing & Apparel';
  return 'Other / Uncategorized';
}

export function detectPaymentMethod(text: string, fallback: PaymentMethod = 'UPI'): PaymentMethod {
  const low = text.toLowerCase();
  if (/credit\s*card|\bcc\b/.test(low)) return 'Credit Card';
  if (/debit\s*card|\bdc\b/.test(low)) return 'Debit Card';
  if (/net\s*bank|neft|imps|rtgs/.test(low)) return 'NetBanking';
  if (/auto[\s-]?debit|autopay|mandate/.test(low)) return 'Auto-Debit';
  if (/\bcash\b/.test(low)) return 'Cash';
  if (/\bupi\b|gpay|google pay|phonepe|paytm/.test(low)) return 'UPI';
  return fallback;
}

export function extractIsoDate(text: string, today: IsoDate): IsoDate {
  const low = text.toLowerCase();
  if (/\byesterday\b/.test(low)) {
    const [y = 2000, m = 1, d = 1] = today.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d - 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}` as IsoDate;
  }
  const iso = /\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(text);
  if (iso?.[1] && iso[2] && iso[3]) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}` as IsoDate;
  }
  const months: Readonly<Record<string, string>> = {
    jan: '01',
    feb: '02',
    mar: '03',
    apr: '04',
    may: '05',
    jun: '06',
    jul: '07',
    aug: '08',
    sep: '09',
    oct: '10',
    nov: '11',
    dec: '12',
  };
  const named =
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(20\d{2}|\d{2})?\b/i.exec(
      text,
    );
  if (named?.[1] && named[2]) {
    const mm = months[named[2].toLowerCase().slice(0, 3)] ?? '01';
    const yy = named[3] ? (named[3].length === 2 ? `20${named[3]}` : named[3]) : today.slice(0, 4);
    return `${yy}-${mm}-${named[1].padStart(2, '0')}` as IsoDate;
  }
  return today;
}

function extractAmountPaise(text: string): number {
  const cleaned = text
    .replace(/\b(20\d{2})\b/g, ' ')
    .replace(/\b(\d{1,2})[-/](\d{1,2})[-/]\d{2,4}\b/g, ' ')
    .replace(
      /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi,
      ' ',
    );
  const m =
    /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s*(k)?/i.exec(cleaned) ??
    /\b([\d,]+(?:\.\d{1,2})?)\s*(k|rs\.?|rupees?|inr)\b/i.exec(cleaned) ??
    /\b(\d[\d,]*(?:\.\d{1,2})?)\b/.exec(cleaned);
  if (!m?.[1]) return 0;
  const base = Number(m[1].replace(/,/g, ''));
  const mult = m[2]?.toLowerCase() === 'k' ? 1000 : 1;
  return Number.isFinite(base) && base > 0 ? Math.round(base * mult * 100) : 0;
}

function detectType(
  clauseLow: string,
  inherited: Exclude<TransactionType, 'transfer'>,
): Exclude<TransactionType, 'transfer'> {
  if (
    /\b(saved?|savings?|daily sav\w*|round.?up\w*|emergency fund|deposit\w*|fd|rd)\b/.test(
      clauseLow,
    )
  )
    return 'savings';
  if (
    /\b(spent|spend|paid|pay|bought|buy|ordered|order|purchased|billed|charged)\b/.test(clauseLow)
  )
    return 'expense';
  if (
    /\b(received?|earned?|income|credited|got paid|refund|cashback|reimburs\w*)\b/.test(clauseLow)
  )
    return 'income';
  return inherited;
}

export function parseNaturalEntries(
  rawText: string,
  today: IsoDate,
  defaultMethod: PaymentMethod = 'UPI',
): TransactionDraft[] {
  const original = rawText.trim();
  if (!original) return [];

  const protectedText = original.replace(/(\d),(?=\d{2,3}\b)/g, '$1');
  const clauses = protectedText
    .split(
      /\s*(?:\n|;|\.(?!\d)|,|\b(?:and\s+also|also|plus|and\s+then|then)\b|\band\b(?=\s+[^,.;]{0,40}(?:₹|rs\.?|inr|\d)))\s*/i,
    )
    .map((c) => c.trim())
    .filter(Boolean);

  const drafts: TransactionDraft[] = [];
  let currentType: Exclude<TransactionType, 'transfer'> = 'expense';

  for (const clause of clauses) {
    const amount = extractAmountPaise(clause);
    if (amount <= 0) {
      const low = clause.toLowerCase();
      if (/\b(saved?|savings?)\b/.test(low)) currentType = 'savings';
      else if (/\b(spent|paid|bought|ordered)\b/.test(low)) currentType = 'expense';
      else if (/\b(received?|earned?|credited)\b/.test(low)) currentType = 'income';
      continue;
    }
    const type = detectType(clause.toLowerCase(), currentType);
    currentType = type;
    drafts.push({
      type,
      amountPaise: paise(amount),
      category: matchCategory(clause, type),
      method: detectPaymentMethod(clause, defaultMethod),
      date: extractIsoDate(clause, today),
      note: clause.slice(0, 80),
    });
  }
  return drafts;
}
