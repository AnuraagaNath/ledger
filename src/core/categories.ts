import type { CategoryGroup, CategoryMeta, PaymentMethod } from './types';

export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  'UPI',
  'Credit Card',
  'Debit Card',
  'Cash',
  'NetBanking',
  'Auto-Debit',
];

const LEGACY_CATEGORY_ALIASES: Readonly<Record<string, string>> = {
  'Daily Interest': 'Interest Earned',
  'Daily Saver': 'Auto-Save / Recurring',
  'Round-ups': 'Spare Change / Goal Savings',
};

export function normalizeCategory(category: string): string {
  const trimmed = category.trim();
  return LEGACY_CATEGORY_ALIASES[trimmed] ?? trimmed;
}

export const CATEGORY_GROUPS: readonly CategoryGroup[] = [
  {
    id: 'housing',
    name: 'Housing & Utilities',
    type: 'expense',
    icon: 'home',
    subs: [
      'House Rent',
      'Society Maintenance',
      'Electricity Bill',
      'Piped Gas / LPG',
      'Water Bill',
      'Broadband / Wi-Fi',
      'Mobile Recharge / Postpaid',
      'DTH / Cable TV',
      'Appliances Rent',
      'Home Repairs & Plumbing',
      'Electrical & Appliance Repair',
      'Pest Control',
      'Maid / Housekeeping',
      'Cook / Chef',
      'Driver Salary',
      'Parking Fee',
    ],
  },
  {
    id: 'food',
    name: 'Food & Dining',
    type: 'expense',
    icon: 'utensils',
    subs: [
      'Groceries & Supermarket',
      'Vegetables & Fruits',
      'Milk & Dairy',
      'Restaurants & Dining Out',
      'Food Delivery (Swiggy/Zomato)',
      'Quick Commerce (Blinkit/Zepto)',
      'Coffee / Tea & Cafes',
      'Street Food & Snacks',
      'Bakery & Desserts',
      'Office Lunch / Canteen',
      'Drinking Water Cans',
      'Meat / Eggs / Fish',
    ],
  },
  {
    id: 'transport',
    name: 'Transport & Fuel',
    type: 'expense',
    icon: 'car',
    subs: [
      'Petrol / Diesel',
      'EV Charging',
      'Cab / Auto (Uber/Ola/Rapido)',
      'Metro / Local Train / Bus',
      'FASTag & Tolls',
      'Vehicle Service & Repairs',
      'Tyres & Battery',
      'Car / Bike Wash',
      'Parking Charges',
      'Vehicle Insurance',
      'Intercity Train / Bus',
      'Flights',
    ],
  },
  {
    id: 'subscriptions',
    name: 'Subscriptions & Digital',
    type: 'expense',
    icon: 'repeat',
    subs: [
      'OTT Video (Netflix/Prime/Hotstar)',
      'Music (Spotify/Apple Music)',
      'Cloud Storage (iCloud/Google One)',
      'Software & AI Tools',
      'News & Publications',
      'Delivery Pass (One/Pass)',
      'Gaming & Apps',
      'Domain & Web Hosting',
    ],
  },
  {
    id: 'shopping',
    name: 'Shopping & Lifestyle',
    type: 'expense',
    icon: 'bag',
    subs: [
      'Clothing & Apparel',
      'Footwear & Accessories',
      'Electronics & Gadgets',
      'Home Decor & Furnishings',
      'Kitchen & Appliances',
      'Personal Grooming & Salon',
      'Skincare & Cosmetics',
      'Laundry & Dry Cleaning',
      'Books & Stationery',
      'Gifts & Occasions',
    ],
  },
  {
    id: 'health',
    name: 'Health & Wellness',
    type: 'expense',
    icon: 'heart',
    subs: [
      'Doctor Consultation',
      'Medicines & Pharmacy',
      'Lab Tests & Diagnostics',
      'Dental & Optical',
      'Hospitalization',
      'Gym & Fitness',
      'Sports & Gear',
      'Therapy & Mental Wellness',
      'Health Insurance',
    ],
  },
  {
    id: 'emis',
    name: 'Bills, EMIs & Taxes',
    type: 'expense',
    icon: 'landmark',
    subs: [
      'Home Loan EMI',
      'Car / Bike Loan EMI',
      'Personal Loan EMI',
      'Education Loan EMI',
      'Credit Card Bill',
      'Bank / Late Fees',
      'Income Tax / Advance Tax',
      'CA / Legal Fees',
    ],
  },
  {
    id: 'family',
    name: 'Family & Dependents',
    type: 'expense',
    icon: 'users',
    subs: [
      'Parents Support',
      'School / College Fees',
      'Coaching & Tuition',
      'Childcare / Daycare',
      'Kids Toys & Supplies',
      'Pet Food & Vet Care',
      'Domestic Help Bonus',
    ],
  },
  {
    id: 'travel',
    name: 'Travel & Leisure',
    type: 'expense',
    icon: 'compass',
    subs: [
      'Hotels & Stays',
      'Movies & Events',
      'Weekend Getaways',
      'Sightseeing & Activities',
      'Visa & Passport Fees',
      'Travel Insurance',
      'Luggage & Travel Gear',
    ],
  },
  {
    id: 'investments',
    name: 'Investments & Savings',
    type: 'expense',
    icon: 'trending',
    subs: [
      'Mutual Fund SIP',
      'Stocks & Equity',
      'PPF / EPF / NPS',
      'Fixed Deposit / RD',
      'Gold / SGB',
      'Term / Life Insurance',
    ],
  },
  {
    id: 'transfers',
    name: 'Transfers & Cash',
    type: 'expense',
    icon: 'repeat',
    subs: ['ATM / Cash Withdrawal', 'Account Transfer', 'Self Transfer', 'UPI / Wallet Transfer'],
  },
  {
    id: 'people_transfers',
    name: 'People & Transfers',
    type: 'expense',
    icon: 'users',
    subs: [
      'Sent to Friends / Family',
      'Bill Splits & Reimbursements',
      'Loans Given to People',
      'Cash Handouts / Pocket Money',
      'Other Person-to-Person Transfer',
    ],
  },
  {
    id: 'social',
    name: 'Social & Celebrations',
    type: 'expense',
    icon: 'users',
    subs: [
      'Friends Hangouts & Parties',
      'Weddings & Functions',
      'Festivals & Puja',
      'Hosting & Guests',
    ],
  },
  {
    id: 'charity',
    name: 'Charity & Giving',
    type: 'expense',
    icon: 'heart',
    subs: ['Donations & NGOs', 'Religious Offerings', 'Tips & Appreciation', 'Community Support'],
  },
  {
    id: 'services',
    name: 'Documents & Services',
    type: 'expense',
    icon: 'landmark',
    subs: [
      'Courier & Shipping',
      'Printing & Photocopy',
      'Govt Fees & Documents',
      'Postal & Notary',
    ],
  },
  {
    id: 'misc',
    name: 'Miscellaneous',
    type: 'expense',
    icon: 'layers',
    subs: ['Uncategorized', 'One-Off Expenses', 'Penalties & Fines', 'Other / Uncategorized'],
  },
  {
    id: 'income',
    name: 'Income & Refunds',
    type: 'income',
    icon: 'arrowDown',
    subs: [
      'Salary',
      'Freelance / Consulting',
      'Reimbursement',
      'Refund / Cashback',
      'Rental Income',
      'Dividend / Interest',
      'Other Income',
    ],
  },
  {
    id: 'savings',
    name: 'Savings & Interest',
    type: 'savings',
    icon: 'piggy',
    subs: [
      'Auto-Save / Recurring',
      'Spare Change / Goal Savings',
      'Emergency Fund',
      'Interest Earned',
      'FD / RD / Deposit',
      'Savings Withdrawal',
    ],
  },
];

export const CATEGORY_INDEX: Readonly<Record<string, CategoryMeta>> = (() => {
  const index: Record<string, CategoryMeta> = {};
  for (const g of CATEGORY_GROUPS) {
    for (const sub of g.subs) {
      index[sub] = { groupId: g.id, groupName: g.name, icon: g.icon, type: g.type };
    }
  }
  return index;
})();

export function getCategoryMeta(category: string): CategoryMeta {
  const canonical = normalizeCategory(category);
  return (
    CATEGORY_INDEX[canonical] ?? {
      groupId: 'misc',
      groupName: 'Miscellaneous',
      icon: 'layers',
      type: 'expense',
    }
  );
}
