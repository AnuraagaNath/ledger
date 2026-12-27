"""Canonical category taxonomy and legacy alias normalization."""

from __future__ import annotations

from ledger_services.domain.types import CategoryGroup, CategoryMeta, PaymentMethod

PAYMENT_METHODS: tuple[PaymentMethod, ...] = (
    "UPI",
    "Credit Card",
    "Debit Card",
    "Cash",
    "NetBanking",
    "Auto-Debit",
)

LEGACY_CATEGORY_ALIASES: dict[str, str] = {
    "Daily Interest": "Interest Earned",
    "Daily Saver": "Auto-Save / Recurring",
    "Round-ups": "Spare Change / Goal Savings",
}


def normalize_category(category: str) -> str:
    trimmed = category.strip()
    return LEGACY_CATEGORY_ALIASES.get(trimmed, trimmed)


CATEGORY_GROUPS: tuple[CategoryGroup, ...] = (
    CategoryGroup(
        id="housing",
        name="Housing & Utilities",
        type="expense",
        icon="home",
        subs=(
            "House Rent",
            "Society Maintenance",
            "Electricity Bill",
            "Piped Gas / LPG",
            "Water Bill",
            "Broadband / Wi-Fi",
            "Mobile Recharge / Postpaid",
            "DTH / Cable TV",
            "Appliances Rent",
            "Home Repairs & Plumbing",
            "Electrical & Appliance Repair",
            "Pest Control",
            "Maid / Housekeeping",
            "Cook / Chef",
            "Driver Salary",
            "Parking Fee",
        ),
    ),
    CategoryGroup(
        id="food",
        name="Food & Dining",
        type="expense",
        icon="utensils",
        subs=(
            "Groceries & Supermarket",
            "Vegetables & Fruits",
            "Milk & Dairy",
            "Restaurants & Dining Out",
            "Food Delivery (Swiggy/Zomato)",
            "Quick Commerce (Blinkit/Zepto)",
            "Coffee / Tea & Cafes",
            "Street Food & Snacks",
            "Bakery & Desserts",
            "Office Lunch / Canteen",
            "Drinking Water Cans",
            "Meat / Eggs / Fish",
        ),
    ),
    CategoryGroup(
        id="transport",
        name="Transport & Fuel",
        type="expense",
        icon="car",
        subs=(
            "Petrol / Diesel",
            "EV Charging",
            "Cab / Auto (Uber/Ola/Rapido)",
            "Metro / Local Train / Bus",
            "FASTag & Tolls",
            "Vehicle Service & Repairs",
            "Tyres & Battery",
            "Car / Bike Wash",
            "Parking Charges",
            "Vehicle Insurance",
            "Intercity Train / Bus",
            "Flights",
        ),
    ),
    CategoryGroup(
        id="subscriptions",
        name="Subscriptions & Digital",
        type="expense",
        icon="repeat",
        subs=(
            "OTT Video (Netflix/Prime/Hotstar)",
            "Music (Spotify/Apple Music)",
            "Cloud Storage (iCloud/Google One)",
            "Software & AI Tools",
            "News & Publications",
            "Delivery Pass (One/Pass)",
            "Gaming & Apps",
            "Domain & Web Hosting",
        ),
    ),
    CategoryGroup(
        id="shopping",
        name="Shopping & Lifestyle",
        type="expense",
        icon="bag",
        subs=(
            "Clothing & Apparel",
            "Footwear & Accessories",
            "Electronics & Gadgets",
            "Home Decor & Furnishings",
            "Kitchen & Appliances",
            "Personal Grooming & Salon",
            "Skincare & Cosmetics",
            "Laundry & Dry Cleaning",
            "Books & Stationery",
            "Gifts & Occasions",
        ),
    ),
    CategoryGroup(
        id="health",
        name="Health & Wellness",
        type="expense",
        icon="heart",
        subs=(
            "Doctor Consultation",
            "Medicines & Pharmacy",
            "Lab Tests & Diagnostics",
            "Dental & Optical",
            "Hospitalization",
            "Gym & Fitness",
            "Sports & Gear",
            "Therapy & Mental Wellness",
            "Health Insurance",
        ),
    ),
    CategoryGroup(
        id="emis",
        name="Bills, EMIs & Taxes",
        type="expense",
        icon="landmark",
        subs=(
            "Home Loan EMI",
            "Car / Bike Loan EMI",
            "Personal Loan EMI",
            "Education Loan EMI",
            "Credit Card Bill",
            "Bank / Late Fees",
            "Income Tax / Advance Tax",
            "CA / Legal Fees",
        ),
    ),
    CategoryGroup(
        id="family",
        name="Family & Dependents",
        type="expense",
        icon="users",
        subs=(
            "Parents Support",
            "School / College Fees",
            "Coaching & Tuition",
            "Childcare / Daycare",
            "Kids Toys & Supplies",
            "Pet Food & Vet Care",
            "Domestic Help Bonus",
        ),
    ),
    CategoryGroup(
        id="travel",
        name="Travel & Leisure",
        type="expense",
        icon="compass",
        subs=(
            "Hotels & Stays",
            "Movies & Events",
            "Weekend Getaways",
            "Sightseeing & Activities",
            "Visa & Passport Fees",
            "Travel Insurance",
            "Luggage & Travel Gear",
        ),
    ),
    CategoryGroup(
        id="investments",
        name="Investments & Savings",
        type="expense",
        icon="trending",
        subs=(
            "Mutual Fund SIP",
            "Stocks & Equity",
            "PPF / EPF / NPS",
            "Fixed Deposit / RD",
            "Gold / SGB",
            "Term / Life Insurance",
        ),
    ),
    CategoryGroup(
        id="transfers",
        name="Transfers & Cash",
        type="expense",
        icon="repeat",
        subs=(
            "ATM / Cash Withdrawal",
            "Account Transfer",
            "Self Transfer",
            "UPI / Wallet Transfer",
        ),
    ),
    CategoryGroup(
        id="people_transfers",
        name="People & Transfers",
        type="expense",
        icon="users",
        subs=(
            "Sent to Friends / Family",
            "Bill Splits & Reimbursements",
            "Loans Given to People",
            "Cash Handouts / Pocket Money",
            "Other Person-to-Person Transfer",
        ),
    ),
    CategoryGroup(
        id="social",
        name="Social & Celebrations",
        type="expense",
        icon="users",
        subs=(
            "Friends Hangouts & Parties",
            "Weddings & Functions",
            "Festivals & Puja",
            "Hosting & Guests",
        ),
    ),
    CategoryGroup(
        id="charity",
        name="Charity & Giving",
        type="expense",
        icon="heart",
        subs=(
            "Donations & NGOs",
            "Religious Offerings",
            "Tips & Appreciation",
            "Community Support",
        ),
    ),
    CategoryGroup(
        id="services",
        name="Documents & Services",
        type="expense",
        icon="landmark",
        subs=(
            "Courier & Shipping",
            "Printing & Photocopy",
            "Govt Fees & Documents",
            "Postal & Notary",
        ),
    ),
    CategoryGroup(
        id="misc",
        name="Miscellaneous",
        type="expense",
        icon="layers",
        subs=(
            "Uncategorized",
            "One-Off Expenses",
            "Penalties & Fines",
            "Other / Uncategorized",
        ),
    ),
    CategoryGroup(
        id="income",
        name="Income & Refunds",
        type="income",
        icon="arrowDown",
        subs=(
            "Salary",
            "Freelance / Consulting",
            "Reimbursement",
            "Refund / Cashback",
            "Rental Income",
            "Dividend / Interest",
            "Other Income",
        ),
    ),
    CategoryGroup(
        id="savings",
        name="Savings & Interest",
        type="savings",
        icon="piggy",
        subs=(
            "Auto-Save / Recurring",
            "Spare Change / Goal Savings",
            "Emergency Fund",
            "Interest Earned",
            "FD / RD / Deposit",
            "Savings Withdrawal",
        ),
    ),
)

CATEGORY_INDEX: dict[str, CategoryMeta] = {
    sub: CategoryMeta(group_id=group.id, group_name=group.name, icon=group.icon, type=group.type)
    for group in CATEGORY_GROUPS
    for sub in group.subs
}

_MISC_META = CategoryMeta(
    group_id="misc",
    group_name="Miscellaneous",
    icon="layers",
    type="expense",
)


def get_category_meta(category: str) -> CategoryMeta:
    canonical = normalize_category(category)
    return CATEGORY_INDEX.get(canonical, _MISC_META)
