// What the voice agent knows: word lists for understanding a timber shop's customers and orders, in English,
// Tamil and "Tanglish". Pure data (no screen code), used by voicebrain.js.
// Entries written as "Canonical|alias|alias|தமிழ்" lines are split once when the agent starts.

const lines = (s) => s.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
const list = (s) => s.split(/[\s,]+/).map((w) => w.trim()).filter(Boolean);

// ---------------------------------------------------------------- numbers (Tamil)
// value → spoken forms. Fused forms (இருபத்தைந்து, ஏழரை, எட்டடி, எட்டுக்கு) are generated from these in voicebrain.js.
export const TA_UNITS = {
  1: ["ஒன்று", "ஒண்ணு", "ஒன்னு", "ஒன்ணு"], 2: ["இரண்டு", "ரெண்டு", "இரெண்டு", "ரண்டு"], 3: ["மூன்று", "மூணு", "மூனு"],
  4: ["நான்கு", "நாலு", "நாங்கு"], 5: ["ஐந்து", "அஞ்சு", "அஞ்சி"], 6: ["ஆறு"], 7: ["ஏழு"], 8: ["எட்டு"],
  9: ["ஒன்பது", "ஒம்பது", "ஒம்போது"],
};
export const TA_WORD_NUMBERS = {
  "ஒரு": 1, "ஓர்": 1, "பத்து": 10, "பதினொன்று": 11, "பதினொண்ணு": 11, "பதினொன்னு": 11, "பதினோரு": 11,
  "பன்னிரண்டு": 12, "பன்னெண்டு": 12, "பனிரெண்டு": 12, "பன்னிரெண்டு": 12, "பனிரண்டு": 12, "பன்னண்டு": 12,
  "பதிமூன்று": 13, "பதிமூணு": 13, "பதின்மூன்று": 13, "பதினான்கு": 14, "பதினாலு": 14, "பதிநாலு": 14,
  "பதினைந்து": 15, "பதினஞ்சு": 15, "பதினைஞ்சு": 15, "பதினாறு": 16, "பதினேழு": 17, "பதினெட்டு": 18,
  "பத்தொன்பது": 19, "பத்தொம்பது": 19, "இருபது": 20, "முப்பது": 30, "நாற்பது": 40, "நாப்பது": 40,
  "ஐம்பது": 50, "அம்பது": 50, "அய்ம்பது": 50, "அறுபது": 60, "எழுபது": 70, "எண்பது": 80, "தொண்ணூறு": 90,
  "நூறு": 100, "இருநூறு": 200, "முந்நூறு": 300, "முன்னூறு": 300, "நானூறு": 400, "நாநூறு": 400, "ஐநூறு": 500,
  "ஐந்நூறு": 500, "அஞ்ஞூறு": 500, "அறுநூறு": 600, "எழுநூறு": 700, "எண்ணூறு": 800, "தொள்ளாயிரம்": 900,
  "ஆயிரம்": 1000, "பூஜ்ஜியம்": 0, "பூஜ்யம்": 0, "பூஜியம்": 0, "சைபர்": 0, "ஜீரோ": 0, "சுழியம்": 0, "ஸீரோ": 0,
};
// a tens word as it joins the next number: இருபத்து / இருபத்தி + ஐந்து
export const TA_TENS_STEMS = {
  20: ["இருபத்து", "இருபத்தி"], 30: ["முப்பத்து", "முப்பத்தி"], 40: ["நாற்பத்து", "நாற்பத்தி", "நாப்பத்து", "நாப்பத்தி"],
  50: ["ஐம்பத்து", "ஐம்பத்தி", "அம்பத்து", "அம்பத்தி"], 60: ["அறுபத்து", "அறுபத்தி"], 70: ["எழுபத்து", "எழுபத்தி"],
  80: ["எண்பத்து", "எண்பத்தி"], 90: ["தொண்ணூற்று", "தொண்ணூற்றி", "தொண்ணூத்து", "தொண்ணூத்தி"],
};
export const TA_HUNDRED_STEMS = {
  100: ["நூற்று", "நூற்றி", "நூத்து", "நூத்தி"], 200: ["இருநூற்று", "இருநூற்றி", "இருநூத்தி"],
  300: ["முந்நூற்று", "முன்னூற்று", "முன்னூத்தி"], 400: ["நானூற்று", "நானூத்தி"], 500: ["ஐநூற்று", "ஐநூத்தி", "அஞ்ஞூத்தி"],
  600: ["அறுநூற்று", "அறுநூத்தி"], 700: ["எழுநூற்று", "எழுநூத்தி"], 800: ["எண்ணூற்று", "எண்ணூத்தி"],
  900: ["தொள்ளாயிரத்து", "தொள்ளாயிரத்தி"], 1000: ["ஆயிரத்து", "ஆயிரத்தி"],
};
// "Tanglish": Tamil numbers typed or heard in English letters
export const TANGLISH_NUMBERS = {
  onnu: 1, onu: 1, oru: 1, rendu: 2, irandu: 2, moonu: 3, munu: 3, moonru: 3, naalu: 4, nalu: 4, naangu: 4, anju: 5, aindhu: 5,
  ainthu: 5, aaru: 6, ezhu: 7, elu: 7, ettu: 8, onbadhu: 9, onbathu: 9, ombodhu: 9, ombadhu: 9, pathu: 10, padhu: 10,
  pathinonnu: 11, pannendu: 12, pannirendu: 12, pathimoonu: 13, pathinaalu: 14, pathinanju: 15, pathinaaru: 16,
  pathinezhu: 17, pathinettu: 18, pathombadhu: 19, irupathu: 20, irubathu: 20, muppathu: 30, naapathu: 40,
  naarpathu: 40, aimbathu: 50, ambathu: 50, arubathu: 60, ezhubathu: 70, enbathu: 80, thonnooru: 90, nooru: 100,
  aayiram: 1000, arai: 0.5,
};

// ---------------------------------------------------------------- English shop words written in Tamil script
// (the speech engine writes English words in Tamil letters when the Tamil language is chosen)
export const TA_LOAN = {
  "பிளைவுட்": "plywood", "ப்ளைவுட்": "plywood", "பிளைவுட்டு": "plywood", "பிளைஉட்": "plywood", "ப்ளைஉட்": "plywood",
  "பிளை": "ply", "ப்ளை": "ply", "பிளைவுட்ஸ்": "plywood", "கமர்ஷியல்": "commercial", "கமர்சியல்": "commercial",
  "கமர்ஷல்": "commercial", "கமர்ஷியள்": "commercial", "வாட்டர்ப்ரூஃப்": "waterproof", "வாட்டர்ப்ரூப்": "waterproof",
  "வாட்டர்புரூப்": "waterproof", "வாட்டர்புரூஃப்": "waterproof", "வாட்டர்": "water", "ப்ரூஃப்": "proof", "புரூப்": "proof",
  "ப்ரூப்": "proof", "மெரைன்": "marine", "மரைன்": "marine", "டோர்": "door", "டோரு": "door", "டோர்ஸ்": "doors",
  "ஃப்ளஷ்": "flush", "பிளஷ்": "flush", "ப்ளஷ்": "flush", "ஃபிளஷ்": "flush", "பிளாஷ்": "flush", "மெம்ப்ரேன்": "membrane",
  "மெம்பிரேன்": "membrane", "மெம்ப்ரைன்": "membrane", "விண்டோ": "window", "விண்டோஸ்": "windows", "வின்டோ": "window",
  "யுபிவிசி": "upvc", "யூபிவிசி": "upvc", "யுபிவிசீ": "upvc", "பிவிசி": "pvc", "பீவிசி": "pvc", "அலுமினியம்": "aluminium",
  "அலுமினிய": "aluminium", "அலுமினம்": "aluminium", "லேமினேட்": "laminate", "லாமினேட்": "laminate", "லேமினேட்டட்": "laminated",
  "சன்மைக்கா": "sunmica", "சன்மிக்கா": "sunmica", "மைக்கா": "mica", "வெனீர்": "veneer", "வினீர்": "veneer", "வெனியர்": "veneer",
  "எம்டிஎஃப்": "mdf", "எம்டிஎப்": "mdf", "போர்டு": "board", "போர்ட்": "board", "ஷீட்": "sheet", "சீட்": "sheet",
  "ஷீட்ஸ்": "sheets", "ஃபிரேம்": "frame", "பிரேம்": "frame", "ஃப்ரேம்": "frame", "கிச்சன்": "kitchen", "வார்ட்ரோப்": "wardrobe",
  "வார்ட்ரோப்ஸ்": "wardrobe", "டிவி": "tv", "டீவி": "tv", "யூனிட்": "unit", "டீக்": "teak", "பைன்": "pine", "ஓக்": "oak",
  "சைஸ்": "size", "சைசு": "size", "கலர்": "colour", "கலரு": "colour", "எம்எம்": "mm", "மிமீ": "mm", "மில்லி": "mm",
  "மில்லிமீட்டர்": "mm", "இஞ்ச்": "inch", "இன்ச்": "inch", "இஞ்சு": "inch", "ஃபீட்": "feet", "பீட்": "feet", "ஃபீட்டு": "feet",
  "செமீ": "cm", "சென்டிமீட்டர்": "cm", "நம்பர்": "number", "நெம்பர்": "number", "போன்": "phone", "ஃபோன்": "phone",
  "மொபைல்": "mobile", "செல்": "cell", "அட்ரஸ்": "address", "அட்ரசு": "address", "சிட்டி": "city", "டவுன்": "town",
  "ரோடு": "road", "ரோட்": "road", "ஸ்ட்ரீட்": "street", "ஸ்டிரீட்": "street", "காலனி": "colony", "கிராஸ்": "cross",
  "மெயின்": "main", "லேஅவுட்": "layout", "லேவுட்": "layout", "ஸ்லைடர்": "slider", "ஸ்லைடிங்": "sliding", "கேஸ்மென்ட்": "casement",
  "கேஸ்மெண்ட்": "casement", "லூவர்": "louver", "லூவர்ஸ்": "louvers", "வில்லா": "villa", "ஃப்ரெஞ்ச்": "french", "பிரெஞ்சு": "french",
  "ஃபோல்டிங்": "folding", "போல்டிங்": "folding", "டில்ட்": "tilt", "டர்ன்": "turn", "கிளாஸ்": "glass", "கண்ணாடி": "glass",
  "வைட்": "white", "ஒயிட்": "white", "வொயிட்": "white", "பிளாக்": "black", "ப்ளாக்": "black", "பிரவுன்": "brown", "ப்ரவுன்": "brown",
  "பிரௌன்": "brown", "கிரே": "grey", "க்ரே": "grey", "ஐவரி": "ivory", "கிரீம்": "cream", "க்ரீம்": "cream", "வால்நட்": "walnut",
  "நேச்சுரல்": "natural", "நேச்சரல்": "natural", "மஹோகனி": "mahogany", "மகோகனி": "mahogany", "ப்ளூ": "blue", "புளூ": "blue",
  "ரெட்": "red", "க்ரீன்": "green", "கிரீன்": "green", "எல்லோ": "yellow", "யெல்லோ": "yellow", "பிங்க்": "pink", "மெரூன்": "maroon",
  "பீஜ்": "beige", "ப்ரான்ஸ்": "bronze", "பிரான்ஸ்": "bronze", "உட்": "wood", "வுட்": "wood", "ஃபினிஷ்": "finish", "பினிஷ்": "finish",
  "கிரைன்": "grain", "க்ரைன்": "grain", "ரப்பர்": "rubber", "ரப்பர்வுட்": "rubberwood", "ஃப்ளெக்ஸி": "flexi", "பிளெக்ஸி": "flexi",
  "ஷட்டரிங்": "shuttering", "சென்ட்ரிங்": "centring", "பிர்ச்": "birch", "பிரீலாம்": "prelam", "ப்ரீலாம்": "prelam",
  "பிளைன்": "plain", "ப்ளைன்": "plain", "பிரிண்டட்": "printed", "பிரின்டட்": "printed", "பெயிண்டட்": "painted", "டபுள்": "double",
  "டிரிபிள்": "triple", "ட்ரிபிள்": "triple", "யெஸ்": "yes", "எஸ்": "yes", "நோ": "no", "ஓகே": "ok", "ஓக்கே": "ok", "பேக்": "back",
  "ரிப்பீட்": "repeat", "சேஞ்ச்": "change", "நெக்ஸ்ட்": "next", "ஸ்டாப்": "stop", "ஹெல்ப்": "help", "டன்": "done",
  "மாடுலர்": "modular", "இன்டீரியர்": "interior", "இன்டீரியர்ஸ்": "interiors", "டபிள்யூபிசி": "wpc", "டபிள்யுபிசி": "wpc",
  "ஹைப்ரிட்": "hybrid", "என்ஜினியர்டு": "engineered", "சால்": "sal", "தேக்கு": "teak", "தேக்கும்": "teak", "மரம்": "wood",
  "கதவு": "door", "கதவுகள்": "doors", "ஜன்னல்": "window", "ஜன்னல்கள்": "windows", "அலமாரி": "wardrobe", "பீரோ": "wardrobe",
  "சமையலறை": "kitchen", "பலகை": "board", "ஒட்டுப்பலகை": "plywood", "நீர்புகா": "waterproof", "சட்டம்": "frame", "நிலை": "frame",
  "நிறம்": "colour", "அளவு": "size", "தடிமன்": "thickness", "டிக்னஸ்": "thickness", "திக்னஸ்": "thickness", "மாடல்": "model",
  "ஃபாயில்": "foil", "பாயில்": "foil", "ஃபாய்ல்": "foil", "டிசைன்": "design", "க்ரூவ்": "groove", "பேனல்": "panel",
  "பாயிண்ட்": "point", "பாய்ண்ட்": "point", "புள்ளி": "point", "டாட்": "dot", "டஜன்": "dozen", "அண்ட்": "and",
};
// several-word Tamil-script forms
export const TA_LOAN_PHRASES = [
  ["வாட்டர் ப்ரூஃப்", "waterproof"], ["வாட்டர் புரூப்", "waterproof"], ["வாட்டர் ப்ரூப்", "waterproof"], ["எம் எம்", "mm"],
  ["எம் டி எஃப்", "mdf"], ["யு பி வி சி", "upvc"], ["பி வி சி", "pvc"], ["டி வி", "tv"], ["சன் மைக்கா", "sunmica"],
  ["லே அவுட்", "layout"], ["உட் ஃபினிஷ்", "wood finish"], ["வுட் ஃபினிஷ்", "wood finish"], ["உட் கிரைன்", "woodgrain"],
  ["மர நிறம்", "wood finish"], ["மர கலர்", "wood finish"], ["டில்ட் அண்ட் டர்ன்", "tilt and turn"], ["கிளாஸ் டு கிளாஸ்", "glass to glass"],
  ["பஸ் ஸ்டாண்ட்", "bus stand"], ["டபிள்யூ பி சி", "wpc"],
];

// ---------------------------------------------------------------- shop words (English and Tanglish)
// word → the catalogue word it means (applied to single words before matching products)
export const SHOP_SYNONYMS = {
  ply: "plywood", plywoods: "plywood", plyboard: "plywood", plyboards: "plywood", playwood: "plywood", piywood: "plywood",
  plywud: "plywood", plaiwood: "plywood", lam: "laminate", laminates: "laminate", laminated: "laminate", sunmica: "laminate",
  sunmika: "laminate", mica: "laminate", formica: "laminate", aluminum: "aluminium", alluminium: "aluminium", alu: "aluminium",
  almirah: "wardrobe", almira: "wardrobe", cupboard: "wardrobe", cupboards: "wardrobe", beeruvu: "wardrobe", bero: "wardrobe",
  alamari: "wardrobe", kathavu: "door", kadhavu: "door", kathavugal: "door", jannal: "window", janal: "window",
  thekku: "teak", tekku: "teak", teakwood: "teak", maram: "wood", wooden: "wood", palagai: "board", chowkat: "frame",
  chaukhat: "frame", chokhat: "frame", nilai: "frame", sattam: "frame", centering: "centring", flexible: "flexi",
  water: "waterproof", watterproof: "waterproof", flash: "flush", waterprof: "waterproof", mahagony: "mahogany", mahogani: "mahogany", meranthi: "meranti", padak: "padauk",
  padouk: "padauk", louvre: "louver", louvres: "louver", louvers: "louver", sliding: "slider", slide: "slider",
  openable: "casement", color: "colour", colours: "colour", colors: "colour", gray: "grey", interior: "interiors",
  television: "tv", mdf: "mdf", hdhmr: "hdhmr", shutter: "shuttering", sheets: "sheet", doors: "door", windows: "window",
  frames: "frame", boards: "board", kitchens: "kitchen", wardrobes: "wardrobe", veneers: "veneer",
};
// words that name a whole kind of product (used to guess the product type)
export const CATEGORY_WORDS = [
  [/ply|mdf|board|lamin|veneer/i, list("plywood ply board mdf hdhmr sheet laminate veneer prelam shuttering birch flexi")],
  [/^(?!.*window).*door/i, list("door flush membrane wpc")],
  [/window|fenesta/i, list("window upvc fenesta aluminium glass slider casement")],
  [/^(?!.*service).*(timber|wood)/i, list("timber wood log teak sal padauk pine mahogany meranti oak maple beech ash")],
  [/interior|modular|kitchen/i, list("kitchen wardrobe interiors modular tv turnkey")],
];
export const QTY_UNITS = list(`sheet sheets sheeps nos no number numbers numbr piece pieces pcs pc unit units set sets door doors window windows
  frame frames plank planks log logs board boards panel panels length lengths qty quantity count bundle bundles`);
export const QTY_UNITS_TA = list("ஷீட் சீட் ஷீட்ஸ் நம்பர் பீஸ் பீசு எண்ணம் எண்ணிக்கை செட் யூனிட் கதவு கதவுகள் ஜன்னல் ஜன்னல்கள் பலகை");

// ---------------------------------------------------------------- colours
// colour name → [words that mean it]. Tamil words included.
export const COLOUR_WORDS = {
  "White": list("white wite whyte வெள்ளை வெள்ளைக்கலர் வெண்மை"), "Ivory": list("ivory ivary offwhite தந்தம்"),
  "Cream": list("cream creme"), "Beige": list("beige beij bage"), "Grey": list("grey gray silver சாம்பல்"),
  "Black": list("black blak கருப்பு கறுப்பு கருமை"), "Brown": list("brown bron பழுப்பு"), "Red": list("red சிவப்பு செவப்பு"),
  "Maroon": list("maroon maroone அரக்கு"), "Blue": list("blue நீலம்"), "Green": list("green பச்சை"),
  "Yellow": list("yellow மஞ்சள்"), "Orange": list("orange ஆரஞ்சு"), "Pink": list("pink இளஞ்சிவப்பு"),
  "Teak": list("teak thekku தேக்கு"), "Walnut": list("walnut"), "Oak": list("oak"), "Mahogany": list("mahogany mahagony"),
  "Natural wood": list("natural இயற்கை"), "Wood finish": list("woodfinish wooden"), "Woodgrain": list("woodgrain"),
  "Bronze": list("bronze வெண்கலம்"), "Plain white": list("plainwhite"),
};
export const COLOUR_PHRASES = [
  [/\boff\s*white\b/, "offwhite"], [/\bwood(en)?\s*(finish|colou?r|look)\b/, "woodfinish"], [/\bwood\s*grain\b/, "woodgrain"],
  [/\bplain\s*white\b/, "plainwhite"], [/\bnatural\s*wood\b/, "natural"], [/\bteak\s*wood\b/, "teak"],
];

// ---------------------------------------------------------------- window / door types (variants that are not sizes)
export const VARIANT_WORDS = {
  "Slider": list("slider sliding slide"), "Casement": list("casement casements openable hinged"), "Tilt & Turn": list("tilt"),
  "Combination": list("combination combo"), "Villa": list("villa"), "Bay": list("bay"), "Glass to Glass": list("glass"),
  "Louvers": list("louver louvers louvre"), "French": list("french"), "Folding": list("folding fold foldable"),
};

// ---------------------------------------------------------------- people's names (common in Tamil Nadu) — spelling help
export const NAMES = list(`
Aadhi Aakash Abdul Abhishek Abishek Adhithya Adithya Ajay Ajith Akash Alagar Alagesan Amar Ambrose Amirtharaj Anand Anandan
Anbalagan Anbu Anbarasan Andrew Anil Anthony Appu Arasu Arivu Arjun Arul Arulmani Arumugam Arun Arunachalam Arvind Aravind Ashok
Ashwin Aswin Ayyappan Ayyasamy Babu Balaji Balakrishnan Balamurugan Balan Balasubramanian Bharath Bhaskar Bose Chandran
Chandrasekar Chandru Chellappa Chellappan Chidambaram Chinnasamy Chinnaswamy Dhanapal Dhanasekar Dhanush Dharma Dharmaraj Deepak
Devaraj Dinesh Dinakaran Durai Duraisamy Elango Elangovan Ezhil Ezhilarasan Ganesan Ganesh Gangadharan Ganapathy Gautham Gopal
Gopalakrishnan Gopi Gokul Govind Govindan Govindaraj Gowtham Gunasekaran Guru Gurusamy Hari Harish Hariharan Ilango Ilayaraja
Immanuel Inbaraj Iniyan Ismail Jagan Jagadeesh Jaishankar Jayakumar Jayaraman Jayaraj Jayaprakash Jeeva Jegan John Joseph Kaali
Kalaiselvan Kalidas Kamal Kamaraj Kandasamy Kannan Kanagaraj Karthi Karthik Karthikeyan Karuppasamy Karuppaiah Karunakaran Kathir
Kathiresan Kathirvel Kesavan Kishore Krishna Krishnamoorthy Krishnan Kumar Kumaravel Kumaresan Kuppusamy Lakshmanan Logesh Lokesh
Madhan Madhavan Mahadevan Mahendran Mahesh Manikandan Mani Manimaran Manivannan Manoj Marimuthu Mariappan Mathivanan Mohan
Mohammed Muthu Muthukumar Muthusamy Murali Murugan Murugesan Nagaraj Nallasamy Nandakumar Narayanan Natarajan Naveen Nithin
Nithish Palanisamy Palani Pandi Pandian Paramasivam Parthiban Perumal Ponraj Prabhu Prabakaran Prakash Praveen Pradeep Prasanth
Prasath Premkumar Purushothaman Raghu Raghavan Raja Rajan Rajendran Rajesh Rajkumar Rajasekar Rakesh Ramesh Raman Ramachandran
Ramalingam Ramasamy Ramkumar Ranjith Rathinam Ravi Ravichandran Ravikumar Saravanan Sasi Sasikumar Sathish Sathya Sekar Selvam
Selvaraj Selvakumar Senthil Senthilkumar Shankar Sankar Shanmugam Siva Sivakumar Sivaraman Sivasankar Somasundaram Sridhar
Srinivasan Sriram Subash Subramani Subramanian Sudhakar Suresh Surya Sundar Sundaram Sundaresan Sukesh Swaminathan Tamilselvan
Thangaraj Thangavel Thirumurugan Thiru Udhaya Udhayakumar Umapathy Vadivel Vasanth Vasu Velmurugan Velu Venkatesan Venkatesh Vetri
Vignesh Vijay Vijayakumar Vikram Vimal Vinoth Vinod Vishnu Viswanathan Yogesh Yuvaraj Abirami Aishwarya Amudha Anitha Anjali Anu
Anusha Bhuvana Chitra Deepa Devi Dhanalakshmi Divya Gayathri Geetha Gomathi Gowri Indira Indhu Jaya Jayanthi Kala Kalaivani
Kalpana Kamala Kamatchi Kavitha Kavya Keerthana Kokila Lakshmi Latha Malathi Malini Meena Meenakshi Mohana Nalini Nandhini
Nirmala Padma Parvathi Pavithra Poongodi Poornima Prema Priya Priyanka Radha Rajeswari Rani Revathi Saranya Saraswathi Sangeetha
Shanthi Selvi Shalini Sharmila Sheela Sindhu Sowmya Sudha Sujatha Suganya Sumathi Sundari Swathi Tamilselvi Thenmozhi Uma Usha
Valli Vani Vanitha Vasuki Vasantha Vidhya Vijaya Yamuna Raj Ram Swamy Samy Nathan Moorthy Murthy Pillai Gounder Nadar Chettiar
Mudaliar Naidu Reddy Iyer Iyengar Thevar Nair Menon Sharma Singh Khan Basha Sheriff Ali Ahmed Rahman Raheem Thomas Paul Peter
Xavier Fernando Das Gandhi Nehru Kamarajar Anna Periyar Bharathi Bharathiyar Rajaji Thiruvalluvar Netaji Patel Ambedkar Rajiv
Avvai Vinayagar Mariamman Sri Annadurai Annamalai Lakshmi/Latsumi/Latchumi/Lachumi John/Jaan/Jan Mohammed/Mugamathu/Mohamed/Muhammad/Mohammad
Shanmugam/Sanmugam Krishnan/Kirushnan Krishna/Kirushna Subramani/Supramani Prakash/Pirakash Priya/Piriya Pradeep/Piratheep Praveen/Piraveen
Sridhar/Sirithar Sriram/Siriram Srinivasan/Sirinivasan Dhakshinamoorthy/Datsinamurthy Babu Kathiravan Senthilnathan Sivaprakash
`);
// words that make a "name" a shop / company name
export const BUSINESS_WORDS = list(`traders trading builders builder constructions construction enterprises enterprise agencies agency
  hardwares hardware interiors interior furniture furnitures timbers timber industries associates developers contractors contractor
  engineers engineering works woods plywoods decors decor designs homes infra projects properties realtors company co pvt ltd private
  limited llp brothers bros sons group groups store stores mart centre center shop showroom studio solutions services carpentry
  carpenters saw mills mill depot`);
// spoken single letters (initials): "R. Ravi"
export const LETTER_NAMES = {
  "ஏ": "A", "பி": "B", "சி": "C", "டி": "D", "ஈ": "E", "எஃப்": "F", "எப்": "F", "ஜி": "G", "எச்": "H", "ஹெச்": "H", "ஐ": "I", "ஜே": "J",
  "கே": "K", "எல்": "L", "எம்": "M", "என்": "N", "ஓ": "O", "பீ": "P", "கியூ": "Q", "ஆர்": "R", "எஸ்": "S", "டீ": "T", "யூ": "U",
  "வி": "V", "வீ": "V", "டபிள்யூ": "W", "எக்ஸ்": "X", "ஒய்": "Y", "இசட்": "Z",
};

// words that show an answer is a sentence, not a name / place ("Idhu vandhu feel panradhu")
export const SENTENCE_WORDS = new Set(list(`
is are was were am be been being the this that these those it its what which who whom whose how why when where there here have has had
do does did done can could will would shall should may might must want wants wanted need needs needed give tell say said says speak
talk talking hello hi hey test testing tested check checking mic microphone hear hearing listen listening going coming doing go come
yes not dont don't i you we they he she me my your our their him her us them to of in on at for with about please thank thanks
sorry feel feeling like just very much good bad nice okay ok because but if or then also again next back repeat help stop wait
minute minutes second seconds moment hold let lets check checking hear listen thing things something nothing anything
idhu ithu adhu athu indha intha andha antha vandhu vanthu enna yenna eppadi yen enga engey yaaru yaar iruku irukku irukka illa
illai aama aamaa seri sari pannu panni panra panradhu pannuradhu panrom sollu sollunga solla pesu pesunga kelu venum vendum vendam
venam naan nee neenga avar avanga avaru enaku enakku unaku unakku paaru paarunga po vaa vanga ponga kekkudha kekudha theriyudha
இது அது இந்த அந்த வந்து என்ன எப்படி ஏன் எங்கே யார் இருக்கு இருக்கிறது இருக்கா இல்ல இல்லை ஆமா சரி பண்ணு பண்றது பண்ணுங்க
சொல்லு சொல்லுங்க பேசு கேளு வேணும் வேண்டும் வேண்டாம் நான் நீ நீங்க அவர் அவங்க எனக்கு உனக்கு ஹலோ டெஸ்ட் ஓகே மைக் கேக்குதா
கேட்குதா பாரு பாருங்க போ வா ஃபீல் ஃபீலிங் தெரியுதா ஆகுது ஆச்சு
`));
// words a name / place answer may begin or end with that are not part of it
export const HONORIFICS = new Set(list(`mr mister mrs miss ms sir saar sar madam mam maam anna akka thambi ayya iyya amma ji garu
  dr doctor சார் மேடம் அண்ணா அக்கா தம்பி அய்யா ஐயா அம்மா திருமதி`));
export const FILLERS = new Set(list(`um umm uh uhh uhm ah aah hmm hm er erm mm mmm so actually basically like please pls plz well
  ஆங் ம்ம் ம்ம்ம் அதாவது என்னன்னா அப்புறம் அப்போ`));

// ---------------------------------------------------------------- places: Tamil Nadu towns, Coimbatore areas, nearby cities
// "Canonical|alias|alias|தமிழ்"
export const PLACES = lines(`
Chennai|Madras|சென்னை|மெட்ராஸ்|மதராஸ்
Coimbatore|Kovai|Covai|Coimbatur|கோயம்புத்தூர்|கோவை|கோயமுத்தூர்|கோயம்புத்தூரு
Madurai|மதுரை
Trichy|Tiruchirappalli|Tiruchi|Trichi|Tiruchirapalli|திருச்சி|திருச்சிராப்பள்ளி
Salem|சேலம்
Tirunelveli|Nellai|திருநெல்வேலி|நெல்லை
Tiruppur|Tirupur|Thiruppur|Thirupur|திருப்பூர்
Erode|ஈரோடு
Vellore|வேலூர்
Thoothukudi|Tuticorin|தூத்துக்குடி
Thanjavur|Tanjore|தஞ்சாவூர்|தஞ்சை
Dindigul|திண்டுக்கல்
Karur|கரூர்
Namakkal|நாமக்கல்
Kanchipuram|Kancheepuram|காஞ்சிபுரம்|காஞ்சி
Cuddalore|கடலூர்
Nagercoil|நாகர்கோவில்
Kanyakumari|கன்னியாகுமரி
Hosur|ஓசூர்
Krishnagiri|கிருஷ்ணகிரி
Dharmapuri|தர்மபுரி
Ooty|Udhagamandalam|Ootacamund|ஊட்டி|உதகமண்டலம்|உதகை
Coonoor|குன்னூர்
Kotagiri|கோத்தகிரி
Gudalur|கூடலூர்
Mettupalayam|மேட்டுப்பாளையம்
Pollachi|பொள்ளாச்சி
Udumalpet|Udumalaipettai|Udumalai|உடுமலைப்பேட்டை|உடுமலை
Palani|பழனி
Dharapuram|தாராபுரம்
Kangeyam|Kangayam|காங்கேயம்
Gobichettipalayam|Gobi|கோபிசெட்டிபாளையம்|கோபி
Sathyamangalam|Sathy|சத்தியமங்கலம்|சத்தி
Bhavani|பவானி
Perundurai|பெருந்துறை
Avinashi|அவிநாசி
Palladam|பல்லடம்
Sulur|சூலூர்
Annur|அன்னூர்
Karamadai|காரமடை
Valparai|வால்பாறை
Kinathukadavu|கிணத்துக்கடவு
Madukkarai|மதுக்கரை
Theni|தேனி
Bodinayakanur|Bodi|போடிநாயக்கனூர்|போடி
Periyakulam|பெரியகுளம்
Cumbum|Kambam|கம்பம்
Virudhunagar|விருதுநகர்
Sivakasi|சிவகாசி
Rajapalayam|ராஜபாளையம்
Srivilliputhur|ஸ்ரீவில்லிபுத்தூர்
Aruppukottai|அருப்புக்கோட்டை
Ramanathapuram|Ramnad|ராமநாதபுரம்
Paramakudi|பரமக்குடி
Sivaganga|சிவகங்கை
Karaikudi|காரைக்குடி
Pudukkottai|புதுக்கோட்டை
Kumbakonam|கும்பகோணம்
Mayiladuthurai|Mayavaram|மயிலாடுதுறை
Nagapattinam|நாகப்பட்டினம்
Tiruvarur|திருவாரூர்
Pattukkottai|பட்டுக்கோட்டை
Ariyalur|அரியலூர்
Perambalur|பெரம்பலூர்
Kallakurichi|கள்ளக்குறிச்சி
Villupuram|விழுப்புரம்
Tindivanam|திண்டிவனம்
Puducherry|Pondicherry|Pondy|புதுச்சேரி|பாண்டிச்சேரி
Tiruvannamalai|திருவண்ணாமலை
Ranipet|ராணிப்பேட்டை
Arakkonam|அரக்கோணம்
Tiruvallur|திருவள்ளூர்
Chengalpattu|செங்கல்பட்டு
Tambaram|தாம்பரம்
Avadi|ஆவடி
Ambur|ஆம்பூர்
Vaniyambadi|வாணியம்பாடி
Tirupattur|திருப்பத்தூர்
Attur|ஆத்தூர்
Mettur|மேட்டூர்
Rasipuram|ராசிபுரம்
Tiruchengode|திருச்செங்கோடு
Kodaikanal|கொடைக்கானல்
Oddanchatram|ஒட்டன்சத்திரம்
Kovilpatti|கோவில்பட்டி
Tenkasi|தென்காசி
Tiruchendur|திருச்செந்தூர்
Marthandam|மார்த்தாண்டம்
Gandhipuram|காந்திபுரம்|@Coimbatore
RS Puram|R S Puram|Rspuram|ஆர் எஸ் புரம்|ஆர்எஸ்புரம்|@Coimbatore
Saibaba Colony|Saibaba Kovil|சாய்பாபா காலனி|சாய்பாபா கோவில்|@Coimbatore
Peelamedu|பீளமேடு|@Coimbatore
Singanallur|சிங்காநல்லூர்|@Coimbatore
Ukkadam|உக்கடம்|@Coimbatore
Town Hall|டவுன்ஹால்|டவுன் ஹால்|@Coimbatore
Podanur|போத்தனூர்|@Coimbatore
Kuniyamuthur|Kuniamuthur|குனியமுத்தூர்|@Coimbatore
Sundarapuram|சுந்தராபுரம்|@Coimbatore
Kovaipudur|கோவைப்புதூர்|@Coimbatore
Vadavalli|வடவள்ளி|@Coimbatore
Thudiyalur|துடியலூர்|@Coimbatore
Vellakinar|Vellakkinar|Vellakinaru|வெள்ளக்கிணறு|வெள்ளகிணறு|@Coimbatore
Kavundampalayam|Goundampalayam|கவுண்டம்பாளையம்|@Coimbatore
Edayarpalayam|இடையர்பாளையம்|@Coimbatore
Periyanaickenpalayam|Periyanayakkanpalayam|PN Palayam|பெரியநாயக்கன்பாளையம்|@Coimbatore
Narasimhanaickenpalayam|நரசிம்மநாயக்கன்பாளையம்|@Coimbatore
Saravanampatti|சரவணம்பட்டி|@Coimbatore
Kalapatti|காளப்பட்டி|@Coimbatore
Ganapathy|கணபதி|@Coimbatore
Ondipudur|ஒண்டிப்புதூர்|@Coimbatore
Hope College|ஹோப் காலேஜ்|@Coimbatore
Race Course|ரேஸ் கோர்ஸ்|@Coimbatore
Tatabad|டாடாபாத்|@Coimbatore
Sidhapudur|சித்தாபுதூர்|@Coimbatore
Selvapuram|செல்வபுரம்|@Coimbatore
Perur|பேரூர்|@Coimbatore
Thondamuthur|தொண்டாமுத்தூர்|@Coimbatore
Kurichi|குறிச்சி|@Coimbatore
Eachanari|ஈச்சனாரி|@Coimbatore
Chettipalayam|செட்டிபாளையம்|@Coimbatore
Malumichampatti|மலுமிச்சம்பட்டி|@Coimbatore
Neelambur|நீலம்பூர்|@Coimbatore
Kovilpalayam|கோவில்பாளையம்|@Coimbatore
Thadagam|தடாகம்|@Coimbatore
Somayampalayam|சோமையம்பாளையம்|@Coimbatore
Kanuvai|கணுவாய்|@Coimbatore
GN Mills|G N Mills|ஜிஎன் மில்ஸ்|ஜி என் மில்ஸ்|@Coimbatore
Kurudampalayam|குருடம்பாளையம்|@Coimbatore
Jothipuram|ஜோதிபுரம்|@Coimbatore
Vilankurichi|விளாங்குறிச்சி|@Coimbatore
Nanjundapuram|நஞ்சுண்டாபுரம்|@Coimbatore
Puliakulam|புலியகுளம்|@Coimbatore
Ram Nagar|ராம் நகர்|@Coimbatore
Telungupalayam|தெலுங்குபாளையம்|@Coimbatore
Idikarai|இடிகரை|@Coimbatore
Karumathampatti|கருமத்தம்பட்டி|@Coimbatore
Palakkad|Palghat|பாலக்காடு
Kochi|Cochin|Ernakulam|கொச்சி|எர்ணாகுளம்
Thrissur|Trichur|திருச்சூர்
Kozhikode|Calicut|கோழிக்கோடு
Thiruvananthapuram|Trivandrum|திருவனந்தபுரம்
Bengaluru|Bangalore|பெங்களூர்|பெங்களூரு
Mysuru|Mysore|மைசூர்
Hyderabad|ஹைதராபாத்
Mumbai|Bombay|மும்பை
Delhi|New Delhi|டெல்லி
Tirupati|திருப்பதி
`);

// address words: Tamil → English, and English words written the way a postal address writes them
export const ADDRESS_WORDS = {
  "தெரு": "Street", "வீதி": "Street", "ரோடு": "Road", "சாலை": "Road", "மெயின்": "Main", "நகர்": "Nagar", "காலனி": "Colony",
  "லேஅவுட்": "Layout", "குறுக்கு": "Cross", "கிராஸ்": "Cross", "புதூர்": "Pudur", "பாளையம்": "Palayam", "புரம்": "Puram",
  "பேட்டை": "Pettai", "கோவில்": "Kovil", "கோயில்": "Kovil", "தோட்டம்": "Thottam", "அருகில்": "Near", "அருகே": "Near",
  "பக்கத்தில்": "Near", "பக்கம்": "Near", "எதிரில்": "Opposite", "எதிரே": "Opposite", "பின்புறம்": "Behind", "ஸ்ட்ரீட்": "Street",
  "அவென்யூ": "Avenue", "அபார்ட்மெண்ட்": "Apartment", "அபார்ட்மென்ட்": "Apartment", "பிளாட்": "Flat", "ப்ளாட்": "Flat",
  "ஸ்கூல்": "School", "ஹாஸ்பிடல்": "Hospital", "ஜங்ஷன்": "Junction", "சர்ச்": "Church", "மசூதி": "Mosque", "காம்ப்ளக்ஸ்": "Complex",
  "மார்க்கெட்": "Market", "ஸ்டாப்": "Stop", "முதல்": "1st", "இரண்டாவது": "2nd", "மூன்றாவது": "3rd", "நான்காவது": "4th",
  "ஐந்தாவது": "5th", "கதவு": "Door", "வீட்டு": "Door", "வீடு": "House", "மாடி": "Floor", "கிராமம்": "Village",
};
export const ORDINALS = { first: "1st", second: "2nd", third: "3rd", fourth: "4th", fifth: "5th", sixth: "6th", seventh: "7th",
  eighth: "8th", ninth: "9th", tenth: "10th" };
export const STREET_WORDS = new Set(list(`street st road rd nagar colony layout lane main cross avenue extension extn phase block
  sector ward village post taluk district pudur palayam puram pettai patti kulam kurichi pakkam halli apartment apartments flat
  plot complex near opposite behind bus stand school church temple kovil market junction signal circle garden gardens park estate
  industrial floor house door no veedhi theru salai தெரு வீதி ரோடு சாலை நகர் காலனி`));
