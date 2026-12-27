"""Multi-entry English natural-language expense, income, and savings parser."""

from __future__ import annotations

import datetime as dt
import math
import re

from ledger_services.domain.money import paise
from ledger_services.domain.types import (
    IsoDate,
    NonTransferType,
    PaymentMethod,
    TransactionDraft,
)

_MONTHS: dict[str, int] = {
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "may": 5,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "oct": 10,
    "nov": 11,
    "dec": 12,
}

_EXPENSE_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (
        re.compile(r"appliance\w*\s*rent|furniture\s*rent|payrentz|rentickle|rentomojo|furlenco"),
        "Appliances Rent",
    ),
    (re.compile(r"house rent|\brent\b|landlord"), "House Rent"),
    (re.compile(r"\blent\b|loan to|gave loan"), "Loans Given to People"),
    (re.compile(r"bill split|split with"), "Bill Splits & Reimbursements"),
    (re.compile(r"pocket money|cash handout"), "Cash Handouts / Pocket Money"),
    (
        re.compile(r"sent to|transferred to|transfer to|paid to friend|sent money|upi to"),
        "Sent to Friends / Family",
    ),
    (re.compile(r"donat\w*|charity|ngo"), "Donations & NGOs"),
    (re.compile(r"temple|church|mosque|offering|daan|zakat"), "Religious Offerings"),
    (re.compile(r"\btip\b|tipped"), "Tips & Appreciation"),
    (re.compile(r"wedding|marriage|function"), "Weddings & Functions"),
    (re.compile(r"festival|puja|diwali|holi|navratri|eid|christmas"), "Festivals & Puja"),
    (re.compile(r"hangout|party|parties"), "Friends Hangouts & Parties"),
    (re.compile(r"courier|dtdc|bluedart|delhivery|shipping"), "Courier & Shipping"),
    (re.compile(r"print\w*|photocopy|xerox"), "Printing & Photocopy"),
    (re.compile(r"fine\b|penalt\w*|challan"), "Penalties & Fines"),
    (
        re.compile(r"netflix|prime video|hotstar|disney|sonyliv|zee5|jiocinema|\bott\b"),
        "OTT Video (Netflix/Prime/Hotstar)",
    ),
    (
        re.compile(r"spotify|apple music|youtube music|wynk|gaana|audible"),
        "Music (Spotify/Apple Music)",
    ),
    (re.compile(r"icloud|google one|dropbox|cloud"), "Cloud Storage (iCloud/Google One)"),
    (
        re.compile(r"openai|chatgpt|claude|adobe|microsoft|notion|canva|software"),
        "Software & AI Tools",
    ),
    (
        re.compile(r"swiggy|zomato|dominos|pizza|kfc|mcdonald|burger|subway|box8"),
        "Food Delivery (Swiggy/Zomato)",
    ),
    (
        re.compile(r"blinkit|zepto|instamart|dunzo|bigbasket|bbdaily"),
        "Quick Commerce (Blinkit/Zepto)",
    ),
    (re.compile(r"coffee|tea|chai|cafe|starbucks|third wave|darshini"), "Coffee / Tea & Cafes"),
    (
        re.compile(r"dmart|reliance smart|lulu|supermarket|grocer|kirana|provision"),
        "Groceries & Supermarket",
    ),
    (
        re.compile(r"restaurant|dinner|lunch|breakfast|biryani|dining|dhaba|bistro"),
        "Restaurants & Dining Out",
    ),
    (re.compile(r"metro|local train|\bbus\b|bmtc|bmrcl"), "Metro / Local Train / Bus"),
    (
        re.compile(r"uber|ola\b|rapido|namma yatri|\bauto\b|\bcab\b|taxi"),
        "Cab / Auto (Uber/Ola/Rapido)",
    ),
    (re.compile(r"petrol|diesel|fuel|hpcl|bpcl|iocl|shell"), "Petrol / Diesel"),
    (
        re.compile(r"airtel|jio|vodafone|bsnl|mobile|recharge|postpaid"),
        "Mobile Recharge / Postpaid",
    ),
    (re.compile(r"pharma|medicine|apollo|medplus|1mg|netmeds|chemist"), "Medicines & Pharmacy"),
    (
        re.compile(r"cloth|apparel|shirt|pant|jeans|myntra|ajio|zudio|zara|westside"),
        "Clothing & Apparel",
    ),
)


def match_category(text: str, tx_type: NonTransferType) -> str:
    low = text.lower()
    if tx_type == "savings":
        if "interest" in low:
            return "Interest Earned"
        if re.search(r"round.?up|spare change|goal", low):
            return "Spare Change / Goal Savings"
        if "emergency" in low:
            return "Emergency Fund"
        if re.search(r"\bfd\b|\brd\b|deposit", low):
            return "FD / RD / Deposit"
        if "withdraw" in low:
            return "Savings Withdrawal"
        return "Auto-Save / Recurring"
    if tx_type == "income":
        if re.search(r"salary|payroll|stipend", low):
            return "Salary"
        if re.search(r"freelanc|consult", low):
            return "Freelance / Consulting"
        if "reimburs" in low:
            return "Reimbursement"
        if re.search(r"refund|cashback|reward", low):
            return "Refund / Cashback"
        if "rent" in low:
            return "Rental Income"
        if re.search(r"dividend|interest", low):
            return "Dividend / Interest"
        return "Other Income"
    for pattern, category in _EXPENSE_RULES:
        if pattern.search(low):
            return category
    return "Other / Uncategorized"


def detect_payment_method(text: str, fallback: PaymentMethod = "UPI") -> PaymentMethod:
    low = text.lower()
    if re.search(r"credit\s*card|\bcc\b", low):
        return "Credit Card"
    if re.search(r"debit\s*card|\bdc\b", low):
        return "Debit Card"
    if re.search(r"net\s*bank|neft|imps|rtgs", low):
        return "NetBanking"
    if re.search(r"auto[\s-]?debit|autopay|mandate", low):
        return "Auto-Debit"
    if re.search(r"\bcash\b", low):
        return "Cash"
    if re.search(r"\bupi\b|gpay|google pay|phonepe|paytm", low):
        return "UPI"
    return fallback


_ISO_DATE_RE = re.compile(r"\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b")
_NAMED_DATE_RE = re.compile(
    r"\b(\d{1,2})(?:st|nd|rd|th)?\s+"
    r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(20\d{2}|\d{2})?\b",
    re.IGNORECASE,
)


def extract_iso_date(text: str, today: IsoDate) -> IsoDate:
    if re.search(r"\byesterday\b", text.lower()):
        return IsoDate((dt.date.fromisoformat(today) - dt.timedelta(days=1)).isoformat())
    iso = _ISO_DATE_RE.search(text)
    if iso:
        return IsoDate(f"{iso.group(1)}-{int(iso.group(2)):02d}-{int(iso.group(3)):02d}")
    named = _NAMED_DATE_RE.search(text)
    if named:
        mm = _MONTHS.get(named.group(2)[:3].lower(), 1)
        year_raw = named.group(3)
        yy = (f"20{year_raw}" if len(year_raw) == 2 else year_raw) if year_raw else today[:4]
        return IsoDate(f"{yy}-{mm:02d}-{int(named.group(1)):02d}")
    return today


def _extract_amount_paise(text: str) -> int:
    cleaned = re.sub(r"\b(20\d{2})\b", " ", text)
    cleaned = re.sub(r"\b(\d{1,2})[-/](\d{1,2})[-/]\d{2,4}\b", " ", cleaned)
    cleaned = re.sub(
        r"\b(\d{1,2})(?:st|nd|rd|th)?\s+"
        r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b",
        " ",
        cleaned,
        flags=re.IGNORECASE,
    )
    match = (
        re.search(r"(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s*(k)?", cleaned, re.IGNORECASE)
        or re.search(r"\b([\d,]+(?:\.\d{1,2})?)\s*(k|rs\.?|rupees?|inr)\b", cleaned, re.IGNORECASE)
        or re.search(r"\b(\d[\d,]*(?:\.\d{1,2})?)\b", cleaned)
    )
    if not match:
        return 0
    base = float(match.group(1).replace(",", ""))
    has_k = bool(match.lastindex and match.lastindex >= 2 and (match.group(2) or "").lower() == "k")
    mult = 1000 if has_k else 1
    return round(base * mult * 100) if math.isfinite(base) and base > 0 else 0


def _detect_type(clause_low: str, inherited: NonTransferType) -> NonTransferType:
    if re.search(
        r"\b(saved?|savings?|daily sav\w*|round.?up\w*|emergency fund|deposit\w*|fd|rd)\b",
        clause_low,
    ):
        return "savings"
    if re.search(
        r"\b(spent|spend|paid|pay|bought|buy|ordered|order|purchased|billed|charged)\b",
        clause_low,
    ):
        return "expense"
    if re.search(
        r"\b(received?|earned?|income|credited|got paid|refund|cashback|reimburs\w*)\b",
        clause_low,
    ):
        return "income"
    return inherited


_SPLIT_RE = re.compile(
    r"\s*(?:\n|;|\.(?!\d)|,|\b(?:and\s+also|also|plus|and\s+then|then)\b|"
    r"\band\b(?=\s+[^,.;]{0,40}(?:₹|rs\.?|inr|\d)))\s*",
    re.IGNORECASE,
)


def parse_natural_entries(
    raw_text: str,
    today: IsoDate,
    default_method: PaymentMethod = "UPI",
) -> list[TransactionDraft]:
    original = raw_text.strip()
    if not original:
        return []
    protected = re.sub(r"(\d),(?=\d{2,3}\b)", r"\1", original)
    clauses = [clause.strip() for clause in _SPLIT_RE.split(protected) if clause.strip()]

    drafts: list[TransactionDraft] = []
    current_type: NonTransferType = "expense"
    for clause in clauses:
        amount = _extract_amount_paise(clause)
        if amount <= 0:
            low = clause.lower()
            if re.search(r"\b(saved?|savings?)\b", low):
                current_type = "savings"
            elif re.search(r"\b(spent|paid|bought|ordered)\b", low):
                current_type = "expense"
            elif re.search(r"\b(received?|earned?|credited)\b", low):
                current_type = "income"
            continue
        tx_type = _detect_type(clause.lower(), current_type)
        current_type = tx_type
        drafts.append(
            TransactionDraft(
                type=tx_type,
                amount_paise=paise(amount),
                category=match_category(clause, tx_type),
                method=detect_payment_method(clause, default_method),
                date=extract_iso_date(clause, today),
                note=clause[:80],
            )
        )
    return drafts
