// Starting categories and general import rules. Nothing personal belongs in this file:
// the code may be public. Personal rules go in your private setup file.
const C = (id, name, icon, grp, nature, x = {}) => ({ id, name, icon, grp, nature, outside_cap: false, budget: null, hidden: false, ...x });
export const CATEGORIES = [
  C('groceries', 'Groceries', 'shopping-basket', 'Food', 'need'),
  C('eating_out', 'Eating out', 'utensils', 'Food', 'want'),
  C('snacks', 'Snacks & tea', 'coffee', 'Food', 'want'),
  C('fuel', 'Fuel', 'fuel', 'Transport', 'need'),
  C('travel', 'Bus & train', 'train-front', 'Transport', 'need'),
  C('taxi', 'Taxi & auto', 'car-taxi-front', 'Transport', 'want'),
  C('vehicle', 'Vehicle service', 'wrench', 'Transport', 'need'),
  C('vehicle_ins', 'Vehicle insurance', 'shield-check', 'Transport', 'need'),
  C('tolls', 'Tolls & parking', 'circle-parking', 'Transport', 'need'),
  C('rent', 'Rent', 'key-round', 'Home', 'need', { outside_cap: true }),
  C('utilities', 'Electricity & water', 'plug-zap', 'Home', 'need'),
  C('gas', 'Cooking gas', 'flame', 'Home', 'need'),
  C('home_supplies', 'Household supplies', 'spray-can', 'Home', 'need'),
  C('home_setup', 'Repairs & moving', 'hammer', 'Home', 'need'),
  C('furniture', 'Furniture & appliances', 'sofa', 'Home', 'want'),
  C('medical', 'Medical', 'stethoscope', 'Health', 'need'),
  C('health_ins', 'Health insurance', 'heart-pulse', 'Health', 'need'),
  C('life_ins', 'Life insurance', 'umbrella', 'Health', 'need'),
  C('baby', 'Baby', 'baby', 'Family', 'need'),
  C('parents', 'Support to parents', 'hand-heart', 'Family', 'need', { outside_cap: true }),
  C('family', 'Family & relatives', 'users', 'Family', 'want'),
  C('gifts', 'Gifts & functions', 'gift', 'Family', 'want'),
  C('festivals', 'Festivals', 'sparkles', 'Family', 'want'),
  C('giving', 'Charity & giving', 'heart-handshake', 'Family', 'need'),
  C('clothing', 'Clothes & shoes', 'shirt', 'Personal', 'want'),
  C('care', 'Personal care', 'scissors', 'Personal', 'need'),
  C('mobile', 'Mobile & internet', 'smartphone', 'Personal', 'need'),
  C('subs', 'Subscriptions', 'repeat', 'Personal', 'want'),
  C('gadgets', 'Phone & gadgets', 'headphones', 'Personal', 'want'),
  C('education', 'Learning', 'book-open', 'Personal', 'need'),
  C('fun', 'Movies & trips', 'ticket', 'Personal', 'want'),
  C('friends', 'Friends', 'party-popper', 'Personal', 'want'),
  C('pets', 'Pets', 'cat', 'Personal', 'need'),
  C('documents', 'Fees & documents', 'file-text', 'Personal', 'need'),
  C('charges', 'Bank charges', 'landmark', 'Personal', 'need'),
  C('untracked', 'Untracked', 'circle-question-mark', 'Personal', 'want'),
  C('other', 'Other', 'tag', 'Personal', 'want'),
  C('deposit', 'Savings deposit', 'piggy-bank', 'Savings', 'saving'),
  C('gold', 'Gold', 'gem', 'Savings', 'saving'),
  C('invest', 'Investments', 'trending-up', 'Savings', 'saving'),
  C('loan', 'Loan repayment', 'hand-coins', 'Debt', 'debt'),
  C('salary', 'Salary', 'briefcase', 'Income', 'income'),
  C('benefits', 'Employer benefits', 'badge-indian-rupee', 'Income', 'income'),
  C('gift_in', 'Gifts received', 'gift', 'Income', 'income'),
  C('interest', 'Interest & cashback', 'percent', 'Income', 'income'),
  C('refund', 'Refunds', 'undo-2', 'Income', 'income'),
  C('other_in', 'Other income', 'tag', 'Income', 'income'),
].map((c, i) => ({ ...c, sort: i }));

// One-time by nature. They count as spending, but a new sofa says nothing about how you will spend next month.
export const LUMPY = new Set(['furniture', 'home_setup', 'gadgets', 'vehicle', 'vehicle_ins', 'health_ins', 'life_ins', 'documents']);

export const ACCOUNTS = [
  { id: 'cash', name: 'Cash', type: 'cash', sort: 0, hidden: false },
  { id: 'bank', name: 'Bank account', type: 'bank', sort: 1, hidden: false },
];

export const ACCOUNT_TYPES = { cash: 'Cash', bank: 'Bank', wallet: 'Wallet', card: 'Credit card', deposit: 'Deposit', investment: 'Investment', loan: 'Loan I owe' };
export const READY = ['cash', 'bank', 'wallet', 'card'];

// {words, category, tag?, from?}  "from" limits a rule to an old Money Manager category.
export const RULES = [
  { words: ['car insurance', 'bike insurance'], category: 'vehicle_ins' },
  { words: ['petrol', 'diesel'], category: 'fuel' },
  { words: ['service', 'tyre', 'puncture'], from: ['Transport'], category: 'vehicle' },
  { words: ['fastag', 'parking', 'toll'], category: 'tolls' },
  { words: ['irctc', 'redbus', 'setc', 'train', 'bus'], category: 'travel' },
  { words: ['rapido', 'taxi', 'auto', 'uber', 'ola', 'driver'], category: 'taxi' },
  { words: ['term insurance', 'life insurance', 'lic'], category: 'life_ins' },
  { words: ['insurance'], category: 'health_ins' },
  { words: ['rent'], category: 'rent' },
  { words: ['broker charge', 'electrician', 'electricals', 'plumbing', 'paint', 'door', 'truck', 'ac repair', 'led'], category: 'home_setup' },
  { words: ['electricity', 'current bill', 'eb bill'], category: 'utilities' },
  { words: ['gas'], category: 'gas' },
  { words: ['cupboard', 'cupboard and chair', 'stool', 'stove', 'washing machine', 'clock', 'fridge', 'kitchen stand', 'fridge stand', 'mattress'], category: 'furniture' },
  { words: ['cleaner', 'washing liquid', 'shampoo', 'bedsheet', 'glass'], category: 'home_supplies' },
  { words: ['monitor', 'mouse', 'charger', 'pixel', 'iphone', 'iphone7'], category: 'gadgets' },
  { words: ['airtel', 'jio', 'recharge'], category: 'mobile' },
  { words: ['youtube', 'google drive', 'netflix', 'claude', 'google ai'], category: 'subs' },
  { words: ['course', 'study material', 'playwright'], category: 'education' },
  { words: ['movie', 'cinema', 'trip'], category: 'fun' },
  { words: ['haircut'], category: 'care' },
  { words: ['credit interest', 'bank charge'], category: 'charges' },
  { words: ['bakreed', 'bakrid', 'ramzan', 'ramadan', 'eid', 'diwali', 'deepavali', 'pongal', 'christmas', 'festival'], category: 'festivals' },
  { words: ['charity', 'donation', 'zakat', 'sadaqah', 'temple', 'mosque', 'church'], category: 'giving' },
  { words: ['passport', 'visa', 'attestation', 'notary', 'income tax', 'certificate'], category: 'documents' },
  { words: ['gift', 'function', 'sweets', 'saree'], category: 'gifts' },
  { words: ['dmart', 'milk', 'vegetables', 'curd', 'ghee', 'egg', 'banana', 'fruits', 'chicken', 'mutton', 'beef', 'fish', 'nuts', 'dry fruits', 'dates', 'water', 'malligai', 'lulu'], category: 'groceries' },
  { words: ['dinner', 'lunch', 'breakfast', 'hotel', 'mandhi', 'briyani', 'biryani', 'pizza', 'grill', 'afternoon food'], category: 'eating_out' },
  { words: ['snacks', 'tea', 'juice', 'icecream', 'coconut'], category: 'snacks' },
  { words: ['chappal', 'jeans', 'pant', 'socks', 'dress', 'burqa', 'slipper', 'bag'], category: 'clothing' },
];

// Old Money Manager category name -> category here, used when no rule matches the note.
export const OLD = {
  Groceries: 'groceries', Rent: 'home_setup', Kitchen: 'home_supplies', Toiletries: 'home_supplies',
  Appliances: 'furniture', Furniture: 'furniture', Household: 'home_supplies', Lunch: 'eating_out', Dinner: 'eating_out',
  'Eating out': 'eating_out', Beverages: 'snacks', Snacks: 'snacks', Food: 'eating_out', Car: 'vehicle', Bike: 'vehicle',
  Bus: 'travel', Train: 'travel', Subway: 'travel', Taxi: 'taxi', Rapido: 'taxi', Transport: 'travel',
  Health: 'medical', Hospital: 'medical', Medicine: 'medical', Family: 'family', Friend: 'friends', 'Social Life': 'friends',
  Clothing: 'clothing', Fashion: 'clothing', Shoes: 'clothing', Apparel: 'clothing', Beauty: 'care', Accessories: 'clothing',
  Recharge: 'mobile', Subscription: 'subs', 'Repair and Maintenance': 'gadgets', Telecom: 'mobile',
  Education: 'education', Culture: 'fun', Movie: 'fun', Pets: 'pets', Gift: 'gifts',
};
