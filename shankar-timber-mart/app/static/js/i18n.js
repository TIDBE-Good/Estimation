// English labels with Tamil sub-labels. t(key) -> "English", L(key) -> bilingual HTML.
const D = {
  home: ["Home", "முகப்பு"], dashboard: ["Dashboard", "டாஷ்போர்டு"], customers: ["Customers", "வாடிக்கையாளர்கள்"],
  customer: ["Customer", "வாடிக்கையாளர்"], newCustomer: ["New Customer", "புதிய வாடிக்கையாளர்"],
  findCustomer: ["Find Customer", "வாடிக்கையாளர் தேடல்"], estimates: ["Estimates", "மதிப்பீடுகள்"],
  estimate: ["Estimate", "மதிப்பீடு"], newEstimate: ["New Estimate", "புதிய மதிப்பீடு"],
  invoices: ["Invoices / Bills", "பில்கள்"], bills: ["Bills", "பில்கள்"], invoice: ["Invoice", "பில்"], payments: ["Payments", "பணம் வரவு"],
  receivePayment: ["Receive Payment", "பணம் பெறு"], reports: ["Reports", "அறிக்கைகள்"], followups: ["Follow-ups", "நினைவூட்டல்கள்"], products: ["Products", "பொருட்கள்"],
  priceList: ["Price List", "விலை பட்டியல்"], productDesigns: ["Product Designs", "பொருள் வடிவமைப்புகள்"], categories: ["Categories", "வகைகள்"], users: ["Staff & Users", "பணியாளர்கள்"],
  settings: ["Company Settings", "நிறுவன அமைப்புகள்"], audit: ["Audit Log", "தணிக்கை பதிவு"], trash: ["Recycle Bin", "நீக்கியவை"],
  backup: ["Backup & Export", "காப்புப்பிரதி"], profile: ["My Account", "என் கணக்கு"], mySettings: ["Settings", "அமைப்புகள்"], logout: ["Log out", "வெளியேறு"],
  more: ["More", "மேலும்"], save: ["Save", "சேமி"], cancel: ["Cancel", "ரத்து"], close: ["Close", "மூடு"], edit: ["Edit", "திருத்து"],
  delete: ["Delete", "நீக்கு"], search: ["Search", "தேடு"], add: ["Add", "சேர்"], next: ["Next", "அடுத்து"], back: ["Back", "பின்"],
  print: ["Print", "அச்சிடு"], pdf: ["PDF", "PDF"], share: ["Share", "பகிர்"], whatsapp: ["WhatsApp", "வாட்ஸ்அப்"],
  convert: ["Make Invoice", "பில் உருவாக்கு"], items: ["Items", "பொருட்கள்"], review: ["Review & Save", "சரிபார்த்து சேமி"],
  addItem: ["Add Item", "பொருள் சேர்"], charges: ["Charges & Services", "கட்டணங்கள் & சேவைகள்"], quantity: ["Quantity", "அளவு"],
  rate: ["Rate", "விலை"], total: ["Total", "மொத்தம்"], grandTotal: ["Grand Total", "மொத்த தொகை"], subtotal: ["Subtotal", "கூட்டுத்தொகை"],
  discount: ["Discount", "தள்ளுபடி"], notes: ["Notes", "குறிப்புகள்"], name: ["Name", "பெயர்"], phone: ["Phone", "தொலைபேசி"],
  address: ["Address", "முகவரி"], deliveryAddress: ["Delivery address", "டெலிவரி முகவரி"], city: ["City", "ஊர்"], state: ["State", "மாநிலம்"],
  date: ["Date", "தேதி"], balance: ["Balance", "நிலுவை"], paid: ["Paid", "செலுத்தியது"], advance: ["Advance", "முன்பணம்"],
  status: ["Status", "நிலை"], assistant: ["Speak / Write", "பேசு / எழுது"], speak: ["Speak", "பேசு"], write: ["Write", "எழுது"],
  type: ["Type", "தட்டச்சு"], theme: ["Theme", "தீம்"], light: ["Light", "வெளிச்சம்"], dark: ["Dark", "இருள்"], language: ["Tamil labels", "தமிழ்"],
  saveEstimate: ["Save Estimate", "மதிப்பீட்டை சேமி"], saveAndInvoice: ["Save & Make Bill", "சேமித்து பில் போடு"],
  todaySales: ["Today's sales", "இன்றைய விற்பனை"], outstanding: ["Outstanding", "நிலுவைத் தொகை"],
  selectCustomer: ["Choose customer", "வாடிக்கையாளரைத் தேர்ந்தெடு"], chooseProduct: ["Choose product", "பொருளைத் தேர்ந்தெடு"],
  allProducts: ["All", "அனைத்தும்"], login: ["Log in", "உள்நுழை"], username: ["Username", "பயனர் பெயர்"], password: ["Password", "கடவுச்சொல்"],
  admin: ["Admin", "நிர்வாகம்"], work: ["Daily work", "தினசரி வேலை"], catalogue: ["Catalogue", "பட்டியல்"],
};

export function t(key) { return (D[key] || [key])[0]; }
export function ta(key) { return (D[key] || [])[1] || ""; }
export function L(key, tag = "span") {
  const [en, tamil] = D[key] || [key, ""];
  return `<${tag} class="lbl">${en}${tamil ? `<small class="ta" lang="ta">${tamil}</small>` : ""}</${tag}>`;
}
