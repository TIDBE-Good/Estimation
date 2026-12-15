// Accuracy test for the voice agent's understanding (app/static/js/voicebrain.js).
// Run: node tests/voice_brain_test.mjs   (exit code 1 when anything is misunderstood)
// Each line is something a person says (or the speech engine writes) and what the agent must understand.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const B = await import(pathToFileURL(path.join(here, "..", "app", "static", "js", "voicebrain.js")).href);
const catalog = JSON.parse(fs.readFileSync(path.join(here, "voice_catalog.json"), "utf8"));
const P = (name) => catalog.products.find((p) => p.name === name);
const choices = (list) => list.map(([a, b]) => ({ value: `${a} x ${b} ft` }));
const PLY = choices([[8, 4], [8, 3], [7, 4], [7, 3], [6, 4], [6, 3]]);
const DOOR = choices([[7, 3], [7, 3.5], [7, 2.5], [6.75, 2.75], [6.5, 3], [6.5, 2.5]]);
const WIN = choices([[3, 3], [4, 3], [4, 4], [5, 4], [6, 4], [6, 5]]);
const sizesFor = (p) => (p.options?.sizes?.length ? choices(p.options.sizes) : /window/i.test(p.name) ? WIN : /door/i.test(p.name) ? DOOR : []);
const ctx = { catalog, sizesFor };
const colours = (...v) => v.map((x) => ({ value: x }));
const variantsOf = (name) => P(name).variants.map((v) => v.name);

let pass = 0;
const fails = [];
const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
function check(group, input, got, want) {
  const ok = typeof want === "function" ? want(got) : stable(got) === stable(want);
  if (ok) pass++; else fails.push(`[${group}] ${JSON.stringify(input)}\n      got:  ${JSON.stringify(got)}\n      want: ${typeof want === "function" ? want.toString() : JSON.stringify(want)}`);
}
const val = (r) => (r && r.value !== undefined ? r.value : r && r.error ? "ERROR" : r);
const run = (group, fn, cases) => cases.forEach(([input, want, opts]) => check(group, input, val(fn(input, opts)), want));

// ---------------------------------------------------------------- mobile numbers
run("phone", B.parsePhone, [
  ["9842212578", "9842212578"], ["98422 12578", "9842212578"], ["98422-12578", "9842212578"], ["+91 98422 12578", "9842212578"],
  ["91 98422 12578", "9842212578"], ["0 98422 12578", "9842212578"], ["098422 12578", "9842212578"], ["984 221 2578", "9842212578"],
  ["nine eight four two two one two five seven eight", "9842212578"], ["nine eight four double two one two five seven eight", "9842212578"],
  ["ninety eight four two two one two five seven eight", "9842212578"], ["ninety eight forty two two one twenty five seventy eight", "9842212578"],
  ["nine eight four two two, one two five seven eight", "9842212578"], ["my number is 98422 12578", "9842212578"],
  ["mobile number 98422 12578", "9842212578"], ["phone 98422 12578 sir", "9842212578"],
  ["98422 12578 98422 12578", "9842212578"], ["98765 43210 no sorry 98765 43211", "9876543211"],
  ["triple nine eight seven six five four three two", "9998765432"], ["nine double eight seven six five four three two one", "9887654321"],
  ["nine eight oh four two two one two five seven", "9804221257"], ["nine eight for two two one to five seven eight", "9842212578"],
  ["ஒன்பது எட்டு நாலு ரெண்டு ரெண்டு ஒன்னு ரெண்டு அஞ்சு ஏழு எட்டு", "9842212578"],
  ["ஒன்பது எட்டு நாலு டபுள் ரெண்டு ஒன்னு ரெண்டு அஞ்சு ஏழு எட்டு", "9842212578"], ["௯௮௪௨௨௧௨௫௭௮", "9842212578"],
  ["98422 பன்னிரண்டு அஞ்சு ஏழு எட்டு", "9842212578"], ["என் நம்பர் 98422 12578", "9842212578"],
  ["seven three nine five eight one six two zero four", "7395816204"], ["six zero zero one two three four five six seven", "6001234567"],
  ["1234567890", "ERROR"], ["hello", "ERROR"], ["12345", "ERROR"],
]);
check("phone-partial", "98422", B.parsePhone("98422").partial, "98422");
check("phone-partial", "98422 + 12578", val(B.parsePhone("12578", { partial: "98422" })), "9842212578");
check("phone-partial", "984 + 2212578", val(B.parsePhone("two two one two five seven eight", { partial: "984" })), "9842212578");
check("phone-partial", "partial then whole number again", val(B.parsePhone("98422 12578", { partial: "98422" })), "9842212578");

// ---------------------------------------------------------------- names
run("name", B.parseName, [
  ["Ravi Kumar", "Ravi Kumar"], ["ravi kumar", "Ravi Kumar"], ["my name is Ravi Kumar", "Ravi Kumar"], ["customer name is Ravi Kumar", "Ravi Kumar"],
  ["the customer's name is Lakshmi Devi", "Lakshmi Devi"], ["his name is Senthil", "Senthil"], ["name Ravi", "Ravi"], ["Mr. Ravi Kumar", "Ravi Kumar"],
  ["Ravi sir", "Ravi"], ["Ravi anna", "Ravi"], ["okay Ravi Kumar", "Ravi Kumar"], ["R Ravi", "R. Ravi"], ["K. Senthil Kumar", "K. Senthil Kumar"],
  ["Ravi no sorry Ravi Kumar", "Ravi Kumar"], ["sent hill kumar", "Senthil Kumar"], ["Sri Murugan Timbers and Hardwares", "Sri Murugan Timbers & Hardwares"],
  ["Arun Builders", "Arun Builders"], ["ABC Constructions", "ABC Constructions"], ["this is Mohan", "Mohan"], ["Anna Durai", "Annadurai"],
  ["ரவி குமார்", "Ravi Kumar"], ["என் பெயர் கோகுல் ஆனந்த்", "Gokul Anand"], ["கஸ்டமர் பேரு செந்தில்", "Senthil"], ["செந்தில் னு பேரு", "Senthil"],
  ["முருகேசன்", "Murugesan"], ["லட்சுமி", "Lakshmi"], ["ஜான்", "John"], ["ஜோசப்", "Joseph"], ["ஆர் செந்தில் குமார்", "R. Senthil Kumar"],
  ["பாலசுப்பிரமணியன்", "Balasubramanian"], ["கார்த்திக்", "Karthik"], ["கணேஷ்", "Ganesh"], ["பிரியா", "Priya"], ["சரவணன்", "Saravanan"],
  ["விஜய் குமார்", "Vijay Kumar"], ["அவர் பெயர் மணிகண்டன்", "Manikandan"], ["நான் சுரேஷ்", "Suresh"],
  ["Idhu Vandhu Feel Panradhu", "ERROR"], ["இது வந்து feel பண்றது", "ERROR"], ["hello can you hear me", "ERROR"], ["what is this", "ERROR"],
  ["one two three", "ERROR"], ["test test testing", "ERROR"], ["how are you", "ERROR"], ["இது என்ன", "ERROR"],
]);
check("name-typed", "sendhil (typed keeps spelling)", val(B.parseName("Sendhil", { typed: true })), "Sendhil");
check("name-known", "shop's own customer spelling", val(B.parseName("ஷங்கர்", { known: ["Shankar Ganesh"] })), "Shankar");

// ---------------------------------------------------------------- towns
const CITY_KNOWN = ["Vellakkinar", "coimbatore", "Kalingarayanpalayam"];
run("city", (t) => B.parseCity(t, { known: CITY_KNOWN }), [
  ["Madurai", "Madurai"], ["madurai", "Madurai"], ["from Madurai", "Madurai"], ["city is Madurai", "Madurai"], ["Madurai city", "Madurai"],
  ["மதுரை", "Madurai"], ["மதுரையிலிருந்து", "Madurai"], ["மதுரைல", "Madurai"], ["kovai", "Coimbatore"], ["Coimbatore", "Coimbatore"],
  ["கோவை", "Coimbatore"], ["கோயம்புத்தூர்", "Coimbatore"], ["Covai", "Coimbatore"], ["Trichy", "Trichy"], ["Tiruchi", "Trichy"], ["திருச்சி", "Trichy"],
  ["Tirupur", "Tiruppur"], ["திருப்பூர்", "Tiruppur"], ["திருப்பூரில்", "Tiruppur"], ["Erode", "Erode"], ["ஈரோடு", "Erode"], ["ஈரோட்டுல", "Erode"],
  ["Salem", "Salem"], ["சேலம்", "Salem"], ["சேலத்துல", "Salem"], ["Pollachi", "Pollachi"], ["பொள்ளாச்சி", "Pollachi"], ["Mettupalayam", "Mettupalayam"],
  ["மேட்டுப்பாளையம்", "Mettupalayam"], ["Thudiyalur", "Thudiyalur"], ["துடியலூர்", "Thudiyalur"], ["thudialur", "Thudiyalur"],
  ["Vellakinar", "Vellakinar"], ["வெள்ளக்கிணறு", "Vellakinar"], ["Saibaba Colony", "Saibaba Colony"], ["சாய்பாபா காலனி", "Saibaba Colony"],
  ["RS Puram", "RS Puram"], ["R S Puram", "RS Puram"], ["ஆர் எஸ் புரம்", "RS Puram"], ["Madras", "Chennai"], ["சென்னை", "Chennai"],
  ["Palghat", "Palakkad"], ["Madhurai", "Madurai"], ["Coimbatur", "Coimbatore"], ["Kalingarayanpalayam", "Kalingarayanpalayam"],
  ["Gandhipuram", "Gandhipuram"], ["peelamedu", "Peelamedu"], ["Annur", "Annur"], ["அன்னூர்", "Annur"], ["Karamadai", "Karamadai"],
  ["Ooty", "Ooty"], ["ஊட்டி", "Ooty"], ["Bangalore", "Bengaluru"], ["Sulur", "Sulur"], ["Tiruppur district", "Tiruppur"],
  ["I don't know the city", "ERROR"],
]);

// ---------------------------------------------------------------- addresses
const addr = (t) => { const r = B.parseAddress(t, { known: CITY_KNOWN }); return r.error ? "ERROR" : [r.value, r.also]; };
[
  ["12 Gandhi Road", ["12 Gandhi Road", {}]], ["number 12 Gandhi Road", ["No. 12 Gandhi Road", {}]],
  ["door number 12 Gandhi Road", ["Door No. 12 Gandhi Road", {}]], ["12 by 3 Gandhi Road", ["12/3 Gandhi Road", {}]],
  ["12/3 Gandhi road", ["12/3 Gandhi Road", {}]], ["first street anna nagar", ["1st Street Anna Nagar", {}]],
  ["12 Gandhi Road Madurai", ["12 Gandhi Road", { city: "Madurai" }]], ["12 Gandhi Road Gandhipuram", ["12 Gandhi Road Gandhipuram", { city: "Coimbatore" }]],
  ["12 Gandhi Road Coimbatore 641012", ["12 Gandhi Road", { pincode: "641012", city: "Coimbatore" }]],
  ["12 காந்தி ரோடு", ["12 Gandhi Road", {}]], ["12 காந்தி தெரு மதுரை", ["12 Gandhi Street", { city: "Madurai" }]],
  ["No 5 2nd cross Saibaba colony", ["No. 5 2nd Cross Saibaba Colony", { city: "Coimbatore" }]],
  ["12 காந்தி ரோடு சாய்பாபா காலனி", ["12 Gandhi Road Saibaba Colony", { city: "Coimbatore" }]],
  ["address is 45 Nehru street", ["45 Nehru Street", {}]], ["twelve Gandhi road", ["12 Gandhi Road", {}]], ["12 A Gandhi road", ["12A Gandhi Road", {}]],
  ["5 Temple Street pincode six four one zero two six", ["5 Temple Street", { pincode: "641026" }]],
  ["12 Gandhi Road no sorry 14 Gandhi Road", ["14 Gandhi Road", {}]], ["ab", "ERROR"],
].forEach(([t, want]) => check("address", t, addr(t), want));

// ---------------------------------------------------------------- products: kind of product
const cat = (t) => { const m = B.matchProduct(t, { catalog }); return m.category?.name || null; };
[
  ["plywood", "Plywood & MDF"], ["ply", "Plywood & MDF"], ["plywood sheets", "Plywood & MDF"], ["பிளைவுட்", "Plywood & MDF"], ["ஒட்டுப்பலகை", "Plywood & MDF"],
  ["MDF", "Plywood & MDF"], ["laminate", "Plywood & MDF"], ["door", "Doors"], ["doors", "Doors"], ["கதவு", "Doors"], ["flush door", "Doors"],
  ["window", "Windows & Doors (Fenesta)"], ["ஜன்னல்", "Windows & Doors (Fenesta)"], ["upvc window", "Windows & Doors (Fenesta)"],
  ["timber", "Timber"], ["wood", "Timber"], ["teak wood", "Timber"], ["மரம்", "Timber"], ["kitchen", "Modular Interiors"], ["wardrobe", "Modular Interiors"],
  ["almirah", "Modular Interiors"], ["cupboard", "Modular Interiors"],
].forEach(([t, want]) => check("category", t, cat(t), want));

// ---------------------------------------------------------------- products: which product
const prod = (t, c = "") => B.matchProduct(t, { catalog, categoryName: c }).product?.name || null;
[
  ["commercial", "Commercial Plywood", "Plywood & MDF"], ["commercial ply", "Commercial Plywood"], ["MR ply", "Commercial Plywood"],
  ["BWR", "Commercial Plywood", "Plywood & MDF"], ["waterproof", "Waterproof Plywood", "Plywood & MDF"], ["water proof ply", "Waterproof Plywood"],
  ["BWP", "Waterproof Plywood"], ["marine ply", "Waterproof Plywood"], ["710 grade", "Waterproof Plywood"], ["PVC", "PVC Plywood"],
  ["pvc board", "PVC Plywood"], ["foam board", "PVC Plywood"], ["rubber wood", "Rubberwood Plywood"], ["flexi", "Flexi Plywood"],
  ["flexible ply", "Flexi Plywood"], ["bending ply", "Flexi Plywood"], ["shuttering", "Film Faced Shuttering Plywood"],
  ["centring ply", "Film Faced Shuttering Plywood"], ["film faced", "Film Faced Shuttering Plywood"], ["birch", "Russian Birch Plywood"],
  ["prelam", "Prelam MDF Board"], ["pre laminated mdf", "Prelam MDF Board"], ["plain mdf", "Plain MDF Board"], ["HDHMR", "Plain MDF Board"],
  ["mdf", null, "Plywood & MDF"], ["sunmica", "Decorative Laminate"], ["laminate sheet", "Decorative Laminate", "Plywood & MDF"],
  ["veneer", "Decorative Veneer", "Plywood & MDF"], ["veneer door", "Veneer Door"], ["flush", "Flush Door", "Doors"], ["membrane", "Membrane Door", "Doors"],
  ["wpc door", null, "Doors"], ["wpc plain door", "WPC Door - Plain"], ["printed door", "Printed Door"], ["uv printed", "WPC Door - UV Printed"],
  ["painted door", "WPC Door - Painted"], ["door frame", "WPC Door Frame", "Doors"], ["laminate door", "Laminate Door"], ["foil door", "Veneer Foil Door"],
  ["upvc window", "UPVC Window"], ["aluminium window", "Aluminium Window"], ["aluminum window", "Aluminium Window"], ["upvc door", "UPVC Door"],
  ["aluminium door", "Aluminium Door"], ["sliding window", null], ["hybrid door", "Hybrid Material Door"], ["engineered wood door", "Engineered Wooden Door"],
  ["burma teak", "Burma Teak"], ["african teak", "African Teak"], ["teak", null], ["sal", "Malaysian White Sal"], ["white sal", "Malaysian White Sal"],
  ["padauk", "Padauk Wood"], ["padak", "Padauk Wood"], ["meranti", "Red Meranti (Malaysian)"], ["pine", "Pine Wood"], ["mahogany", "Mahogany"],
  ["oak", "Oak Wood"], ["maple", "Maple Wood"], ["beech", "Beech Wood"], ["ash", "White Ash Wood"], ["modular kitchen", "Modular Kitchen"],
  ["kitchen", "Modular Kitchen"], ["wardrobe", "Wardrobe"], ["tv unit", "TV Unit"], ["turnkey home", "Turnkey Home Interiors"],
  ["office interior", "Turnkey Office Interiors"], ["கமர்ஷியல் பிளைவுட்", "Commercial Plywood"], ["வாட்டர் ப்ரூஃப் பிளைவுட்", "Waterproof Plywood"],
  ["ஃப்ளஷ் டோர்", "Flush Door"], ["மெம்ப்ரேன் டோர்", "Membrane Door"], ["பர்மா தேக்கு", "Burma Teak"], ["யுபிவிசி விண்டோ", "UPVC Window"],
  ["அலமாரி", "Wardrobe"], ["சன்மைக்கா", "Decorative Laminate"], ["கமர்ஷியல்", "Commercial Plywood", "Plywood & MDF"],
].forEach(([t, want, c]) => check("product", t + (c ? ` (in ${c})` : ""), prod(t, c), want));

// ---------------------------------------------------------------- sizes
const size = (list) => (t) => B.parseSize(t, { choices: list });
run("size-ply", size(PLY), [
  ["8 by 4", "8 x 4 ft"], ["eight by four", "8 x 4 ft"], ["8 x 4", "8 x 4 ft"], ["8x4", "8 x 4 ft"], ["8 into 4", "8 x 4 ft"],
  ["eight into four feet", "8 x 4 ft"], ["8 feet by 4 feet", "8 x 4 ft"], ["8 ft x 4 ft", "8 x 4 ft"], ["8 cross 4", "8 x 4 ft"],
  ["4 by 8", "8 x 4 ft"], ["8/4", "8 x 4 ft"], ["eight four", "8 x 4 ft"], ["84", "8 x 4 ft"], ["size is 8 by 4", "8 x 4 ft"],
  ["எட்டுக்கு நாலு", "8 x 4 ft"], ["8க்கு 4", "8 x 4 ft"], ["எட்டடிக்கு நாலடி", "8 x 4 ft"], ["எட்டு அடி நாலு அடி", "8 x 4 ft"],
  ["2440 by 1220 mm", "8 x 4 ft"], ["2440 by 1220", "8 x 4 ft"], ["standard size", "8 x 4 ft"], ["seven by three", "7 x 3 ft"],
  ["six by three feet", "6 x 3 ft"], ["8 by 4 no sorry 7 by 4", "7 x 4 ft"], ["10 by 5", "10 x 5 ft"], ["big size", "ERROR"],
]);
run("size-door", size(DOOR), [
  ["7 by 3", "7 x 3 ft"], ["seven by three and half", "7 x 3.5 ft"], ["7 by 3.5", "7 x 3.5 ft"], ["84 by 36", "7 x 3 ft"],
  ["84 by 36 inches", "7 x 3 ft"], ["6 and three quarter by 2 and three quarter", "6.75 x 2.75 ft"], ["six point seven five by two point seven five", "6.75 x 2.75 ft"],
  ["ஏழுக்கு மூணு", "7 x 3 ft"], ["ஏழுக்கு மூணரை", "7 x 3.5 ft"], ["ஆறரைக்கு மூணு", "6.5 x 3 ft"], ["ஆறே முக்கால் க்கு ரெண்டே முக்கால்", "6.75 x 2.75 ft"],
  ["7 feet by 30 inches", "7 x 2.5 ft"], ["seven by two and a half", "7 x 2.5 ft"], ["6 and half by 3", "6.5 x 3 ft"],
]);

// ---------------------------------------------------------------- colours
const DOOR_FINISH = colours("Teak", "Walnut", "Oak", "Natural", "White", "Ivory", "Cream", "Grey", "Black", "Brown");
const COMMON = colours("Natural wood", "Teak", "Walnut", "Oak", "Mahogany", "White", "Ivory", "Cream", "Beige", "Grey", "Black", "Brown", "Red", "Maroon", "Blue", "Green", "Yellow", "Wood finish");
run("colour", (t) => B.parseColour(t, { choices: DOOR_FINISH }), [
  ["teak", "Teak"], ["teak colour", "Teak"], ["teak finish", "Teak"], ["walnut", "Walnut"], ["white", "White"], ["வெள்ளை", "White"], ["வைட்", "White"],
  ["off white", "Ivory"], ["brown", "Brown"], ["பழுப்பு", "Brown"], ["கருப்பு", "Black"], ["grey", "Grey"], ["gray", "Grey"], ["silver", "Grey"],
  ["சாம்பல்", "Grey"], ["natural", "Natural"], ["தேக்கு கலர்", "Teak"], ["dark brown", "Brown"], ["golden", "Golden"], ["white colour please", "White"],
]);
run("colour-common", (t) => B.parseColour(t, { choices: COMMON }), [
  ["wood finish", "Wood finish"], ["wooden colour", "Wood finish"], ["மர நிறம்", "Wood finish"], ["natural wood", "Natural wood"], ["natural", "Natural wood"],
  ["mahogany", "Mahogany"], ["red", "Red"], ["சிவப்பு", "Red"], ["blue", "Blue"], ["நீலம்", "Blue"], ["பச்சை", "Green"], ["மஞ்சள்", "Yellow"],
]);

// ---------------------------------------------------------------- type / thickness
const PLYV = variantsOf("Commercial Plywood");
run("variant-ply", (t) => B.parseVariant(t, { variants: PLYV }), [
  ["18 mm", "18 mm"], ["18mm", "18 mm"], ["eighteen mm", "18 mm"], ["18 millimeter", "18 mm"], ["18 ml", "18 mm"], ["18 em em", "18 mm"],
  ["18", "18 mm"], ["eighteen", "18 mm"], ["பதினெட்டு எம்எம்", "18 mm"], ["18 எம் எம்", "18 mm"], ["three fourth inch", "19 mm"], ["3/4 inch", "19 mm"],
  ["half inch", "12 mm"], ["quarter inch", "6 mm"], ["one inch", "25 mm"], ["12", "12 mm"], ["twelve mm", "12 mm"], ["6", "6 mm"], ["nineteen mm", "19 mm"],
  ["20 mm", "ERROR"],
]);
run("variant-laminate", (t) => B.parseVariant(t, { variants: variantsOf("Decorative Laminate") }), [
  ["point 8 mm", "0.8 mm"], ["0.8", "0.8 mm"], ["one mm", "1 mm"], ["1.25", "1.25 mm"], ["one point two five", "1.25 mm"],
]);
run("variant-window", (t) => B.parseVariant(t, { variants: variantsOf("UPVC Window") }), [
  ["slider", "Slider"], ["sliding", "Slider"], ["casement", "Casement"], ["tilt and turn", "Tilt & Turn"], ["combination", "Combination"],
  ["glass to glass", "Glass to Glass"], ["villa", "Villa"], ["ஸ்லைடிங்", "Slider"],
]);
run("variant-other", (t, o) => B.parseVariant(t, o), [
  ["louvre", "Louvers", { variants: variantsOf("Aluminium Window") }], ["french", "French", { variants: variantsOf("UPVC Door") }],
  ["folding", "Folding", { variants: variantsOf("Aluminium Door") }], ["3 by 2", "3 x 2 in", { variants: variantsOf("WPC Door Frame") }],
  ["four by two and half", "4 x 2.5 in", { variants: variantsOf("WPC Door Frame") }], ["5 by 2.5", "5 x 2.5 in", { variants: variantsOf("WPC Door Frame") }],
  ["32 mm", "32 mm", { variants: variantsOf("Flush Door") }], ["thirty two", "32 mm", { variants: variantsOf("Flush Door") }],
]);

// ---------------------------------------------------------------- quantity
run("qty", B.parseQty, [
  ["10", "10"], ["ten", "10"], ["10 sheets", "10"], ["ten sheets", "10"], ["twenty five", "25"], ["25 nos", "25"], ["a dozen", "12"], ["two dozen", "24"],
  ["half dozen", "6"], ["hundred", "100"], ["one hundred and fifty", "150"], ["1,200", "1200"], ["to", "2"], ["for", "4"], ["then", "10"], ["பத்து", "10"],
  ["இருபது", "20"], ["இருபத்தஞ்சு", "25"], ["இருபத்தைந்து", "25"], ["பதினைந்து", "15"], ["நூறு", "100"], ["ரெண்டு", "2"], ["ஒரு ஷீட்", "1"],
  ["பத்து ஷீட்", "10"], ["single", "1"], ["pair", "2"], ["five pieces", "5"], ["quantity 10", "10"], ["முப்பத்திரெண்டு", "32"], ["நாற்பது", "40"],
  ["ஐம்பது", "50"], ["நூற்றி இருபது", "120"], ["many", "ERROR"], ["zero", "ERROR"],
]);

// ---------------------------------------------------------------- yes / no
run("yesno", B.parseYesNo, [
  ["yes", "Yes"], ["yeah", "Yes"], ["ok", "Yes"], ["okay", "Yes"], ["sure", "Yes"], ["correct", "Yes"], ["right", "Yes"], ["yes please", "Yes"],
  ["yes another product", "Yes"], ["one more", "Yes"], ["add another", "Yes"], ["ஆமா", "Yes"], ["ஆம்", "Yes"], ["சரி", "Yes"], ["வேணும்", "Yes"],
  ["இன்னொன்று", "Yes"], ["aama", "Yes"], ["seri", "Yes"], ["yes it is correct", "Yes"],
  ["no", "No"], ["nope", "No"], ["no thanks", "No"], ["no that's all", "No"], ["that's all", "No"], ["that's it", "No"], ["done", "No"], ["finish", "No"],
  ["nothing else", "No"], ["no more", "No"], ["இல்லை", "No"], ["இல்ல", "No"], ["வேண்டாம்", "No"], ["போதும்", "No"], ["அவ்வளவு தான்", "No"],
  ["illa", "No"], ["vendam", "No"], ["pothum", "No"], ["wrong", "No"], ["not correct", "No"], ["maybe", "ERROR"], ["hmm", "ERROR"],
]);

// ---------------------------------------------------------------- commands
run("command", (t) => B.detectCommand(t), [
  ["back", { cmd: "back" }], ["go back", { cmd: "back" }], ["previous", { cmd: "back" }], ["பின்னால்", { cmd: "back" }],
  ["repeat", { cmd: "repeat" }], ["say again", { cmd: "repeat" }], ["what", { cmd: "repeat" }], ["மறுபடியும்", { cmd: "repeat" }],
  ["help", { cmd: "help" }], ["stop", { cmd: "stop" }], ["start again", { cmd: "restart" }], ["next", { cmd: "next" }],
  ["change the phone number", { cmd: "change", field: "phone" }], ["phone number is wrong", { cmd: "change", field: "phone" }],
  ["change name", { cmd: "change", field: "name" }], ["wrong city", { cmd: "change", field: "city" }], ["change size", { cmd: "change", field: "req_size" }],
  ["change colour", { cmd: "change", field: "req_colour" }], ["change thickness", { cmd: "change", field: "est_variant" }],
  ["change quantity", { cmd: "change", field: "est_qty" }], ["change the address", { cmd: "change", field: "address" }],
  ["நம்பர் மாத்து", { cmd: "change", field: "phone" }], ["பேரு தப்பு", { cmd: "change", field: "name" }],
  ["Ravi Kumar", null], ["12 Gandhi road", null], ["eighteen mm", null], ["what is this", null], ["8 by 4", null],
]);

// ---------------------------------------------------------------- a product with its details in one breath
const line = (t) => B.parseProductLine(t, ctx);
[
  ["10 sheets of 18 mm commercial plywood 8 by 4 teak colour", { req_product_type: "Plywood & MDF", req_product: "Commercial Plywood", est_qty: "10", req_size: "8 x 4 ft", est_variant: "18 mm", req_colour: "Teak" }],
  ["commercial ply 18 mm 8 by 4 10 sheets", { req_product_type: "Plywood & MDF", req_product: "Commercial Plywood", est_qty: "10", req_size: "8 x 4 ft", est_variant: "18 mm" }],
  ["2 flush doors 7 by 3", { req_product_type: "Doors", req_product: "Flush Door", est_qty: "2", req_size: "7 x 3 ft" }],
  ["5 upvc sliding windows 4 by 3 white", { req_product_type: "Windows & Doors (Fenesta)", req_product: "UPVC Window", est_qty: "5", req_size: "4 x 3 ft", est_variant: "Slider", req_colour: "White" }],
  ["பத்து ஷீட் 18 எம்எம் கமர்ஷியல் பிளைவுட் எட்டுக்கு நாலு", { req_product_type: "Plywood & MDF", req_product: "Commercial Plywood", est_qty: "10", req_size: "8 x 4 ft", est_variant: "18 mm" }],
  ["wpc door frame 4 by 2 white 10 pieces", { req_product_type: "Doors", req_product: "WPC Door Frame", est_qty: "10", est_variant: "4 x 2 in", req_colour: "White" }],
  ["membrane door teak finish 6 and half by 3", { req_product_type: "Doors", req_product: "Membrane Door", req_size: "6.5 x 3 ft", req_colour: "Teak" }],
  ["burma teak", { req_product_type: "Timber", req_product: "Burma Teak" }],
  ["twenty sheets waterproof ply three fourth inch", { req_product_type: "Plywood & MDF", req_product: "Waterproof Plywood", est_qty: "20", est_variant: "19 mm" }],
  // the speech engine's own spelling of an Indian-accent "ten sheets … eight by four"
  ["then sheets of 18 mm waterproof plywood 8/4", { req_product_type: "Plywood & MDF", req_product: "Waterproof Plywood", est_qty: "10", req_size: "8 x 4 ft", est_variant: "18 mm" }],
  ["than nos flush door 7/3", { req_product_type: "Doors", req_product: "Flush Door", est_qty: "10", req_size: "7 x 3 ft" }],
  ["5 flash doors 7/3", { req_product_type: "Doors", req_product: "Flush Door", est_qty: "5", req_size: "7 x 3 ft" }],
  ["பாத்து சீட் பதினெட்டு எம் எம் வாட்டர் ப்ரூப் வேணும்", { req_product_type: "Plywood & MDF", req_product: "Waterproof Plywood", est_qty: "10", est_variant: "18 mm" }],
].forEach(([t, want]) => check("product-line", t, line(t), want));
// "then" is a count only right before "sheets", "nos", "pieces" …
check("ten-alike", "then sheets in a sentence", B.understand("then sheets of 18 mm waterproof plywood 8/4", ctx).products.map((x) => x.est_qty), ["10"]);
check("ten-alike", "plywood then doors", B.understand("commercial plywood then flush doors", ctx).products.map((x) => x.est_qty || ""), ["", ""]);
check("ten-alike", "tin sheets", B.prep("tin sheets"), "tin sheets");
check("ten-alike", "and then", B.prep("plywood and then sheets"), "plywood and then sheets");

// ---------------------------------------------------------------- everything in one sentence
const KNOWN = { name: ["Shankar Ganesh"], city: CITY_KNOWN };
const und = (t) => {
  const r = B.understand(t, { ...ctx, known: KNOWN });
  r.products = r.products.map(({ candidates, ...x }) => x); // the choices offered are checked elsewhere
  return Object.fromEntries(Object.entries(r).filter(([k, v]) => k !== "found" && !(Array.isArray(v) && !v.length)));
};
[
  ["Ravi Kumar 98765 43210", { phone: "9876543210", name: "Ravi Kumar" }],
  ["Ravi Kumar from Madurai", { name: "Ravi Kumar", city: "Madurai" }],
  ["customer name Ravi Kumar mobile 98765 43210 address 12 Gandhi Road Madurai he needs 10 sheets of 18 mm commercial plywood 8 by 4",
    { phone: "9876543210", name: "Ravi Kumar", address: "12 Gandhi Road", city: "Madurai",
      products: [{ req_product_type: "Plywood & MDF", req_product: "Commercial Plywood", est_qty: "10", req_size: "8 x 4 ft", est_variant: "18 mm" }] }],
  ["ரவி குமார் 98765 43210 மதுரை", { phone: "9876543210", name: "Ravi Kumar", city: "Madurai" }],
  ["my name is Senthil and my number is 9876543210", { phone: "9876543210", name: "Senthil" }],
  ["10 sheets commercial ply and 2 flush doors", { products: [{ req_product_type: "Plywood & MDF", req_product: "Commercial Plywood", est_qty: "10" }, { req_product_type: "Doors", req_product: "Flush Door", est_qty: "2" }] }],
  ["Gandhi Road Coimbatore", { address: "Gandhi Road", city: "Coimbatore" }],
  ["ரவி குமார் மதுரை பிளைவுட் வேணும்", { name: "Ravi Kumar", city: "Madurai", products: [{ req_product_type: "Plywood & MDF" }] }],
  ["Lakshmi from Pollachi needs flush door", { name: "Lakshmi", city: "Pollachi", products: [{ req_product_type: "Doors", req_product: "Flush Door" }] }],
].forEach(([t, want]) => check("understand", t, und(t), want));

// ---------------------------------------------------------------- harder, real-life sentences
run("phone-hard", B.parsePhone, [
  ["தொண்ணூத்தி எட்டு நாப்பத்தி ரெண்டு இருபத்தி ஒன்னு இருபத்தஞ்சு எழுபத்தி எட்டு", "9842212578"], ["98 422 125 78", "9842212578"],
  ["my mobile number is nine eight four two two, one two five seven eight", "9842212578"], ["98422 12578 that's my number", "9842212578"],
  ["nine eight four two two one two five seven eight nine", "ERROR"], ["phone number nine eight four two two one two five seven eight please", "9842212578"],  // English digits written in Tamil letters (Tamil chosen), sound-alikes in a row, "oh" runs, pairs, tens + zero
  ["நைன் எய்ட் ஃபோர் டபுள் டூ ஒன் டூ ஃபைவ் செவன் எய்ட்", "9842212578"], ["நைன் ட்ரிபிள் ஜீரோ ட்ரிபிள் ஜீரோ டபுள் ஜீரோ ஒன்", "9000000001"],
  ["ate won to to three three for for five five", "8122334455"], ["nine oh oh oh oh oh oh oh oh one", "9000000001"],
  ["nine five zero zero six nineteen ninety nine", "9500619909"], ["six six five nine four forty ninety zero", "6659440900"],
  ["nain ait for to to won to fiv sevan ait", "9842212578"], ["98422 பன்னிரண்டு 578", "9842212578"],
  // Tamil: spoken forms, pairs (joining and full tens), double, fillers, correction; Tanglish the same
  ["எட்டு மூணு எட்டு மூனு மூணு ஆறு எட்டு ஏலு சைபர் ஆறு", "8383368706"], ["ஒன்பத்து ஏழு ஒண்ணு எட்டு நாழு எட்டு நாலு அஞ்ச் ஏலு எட்டு", "9718484578"],
  ["ஒன்பது ஆறு மூணு பூஜ்ஜியம் எட்டு ரெட்டை அஞ்சு ஏழு ஆறு ஒம்பது", "9630855769"], ["எண்பத்தி எட்டு சுழியம் ரெண்டு தொண்ணூற்று ஒண்ணு நாற்பத்தி மூனு இருபத்தி அஞ்ச்", "8802914325"],
  ["தொண்ணூற்று ஆறு முப்பது எண்பத்தி அஞ்சு அம்பத்தி ஏலு அறுபத்து ஒன்பத்து", "9630855769"], ["போன் நம்பர் ஒம்பது ஏழு ஒன்ணு எட்டு நான்கு எட்டு நாழு ஐந்து எழு எட்டு ங்க", "9718484578"],
  ["9123456789 சாரி ஒன்பத்து ஆறு மூன்று சைபர் எட்டு அஞ்ச் அஞ்ச் ஏலு ஆறு ஒன்பத்து", "9630855769"], ["96308 அஞ்ச் அஞ்சு ஏலு ஆறு ஒம்பது", "9630855769"],
  ["en number onbathu yelu onu yettu nalu ettu naangu anju yelu ettu sir", "9718484578"], ["rettai ettu sunnam randu ombadhu onnu naangu moonru randu anju", "8802914325"],
  ["thonnootri aru muppathu enbathi aindhu ambathi elu arubathi onbathu", "9630855769"], ["arubathi aindhu onu sunnam narpathi onnu irupathu onu muppathi aru", "6510412136"],
  ["ombodhu yelu onnu eight four yettu naalu anju seven eight", "9718484578"], ["நைன் ஏழு ஒன் எட்டு four எட்டு நாலு ஃபைவ் செவன் எய்ட்", "9718484578"],
]);
run("name-hard", B.parseName, [
  ["Ravi Kumar from Madurai", "Ravi Kumar"], ["Ravi Kumar 98422 12578", "Ravi Kumar"], ["Murugan Timber Depot", "Murugan Timber Depot"],
  ["M K Stalin", "M. K. Stalin"], ["சுரேஷ் குமார்", "Suresh Kumar"], ["முத்துக்குமார்", "Muthukumar"], ["வேலு", "Velu"], ["ராஜா", "Raja"],
  ["கிருஷ்ணன்", "Krishnan"], ["ஸ்ரீதர்", "Sridhar"], ["பிரகாஷ்", "Prakash"], ["தினேஷ்", "Dinesh"], ["அருண்", "Arun"], ["தமிழ்செல்வன்", "Tamilselvan"],
  ["ராமசாமி", "Ramasamy"], ["பழனிசாமி", "Palanisamy"], ["Mister Ravi", "Ravi"], ["Ravi Kumar sir", "Ravi Kumar"], ["ரவி மதுரையிலிருந்து", "Ravi"],
]);
// names from all over India and the world, as the Tamil and English speech engines write them
run("name-world", B.parseName, [
  ["கயல்விழி", "Kayalvizhi"], ["அருள்மொழி", "Arulmozhi"], ["வெற்றிவேல்", "Vetrivel"], ["நெடுஞ்செழியன்", "Nedunchezhiyan"], ["அஞ்சு", "Anju"],
  ["உன்னிகிருஷ்ணன்", "Unnikrishnan"], ["ஸ்ரீஜித்", "Sreejith"], ["அனூப்", "Anoop"], ["ஜிதின்", "Jithin"], ["மஞ்சுநாத்", "Manjunath"], ["ராகவேந்திரா", "Raghavendra"],
  ["வெங்கட்ரமணா", "Venkataramana"], ["சீனிவாச ராவ்", "Srinivasa Rao"], ["மகேஷ் பாபு", "Mahesh Babu"], ["சாய் கிரண்", "Sai Kiran"], ["சிரஞ்சீவி", "Chiranjeevi"],
  ["ராகுல் சர்மா", "Rahul Sharma"], ["அமித் குமார்", "Amit Kumar"], ["ஹர்பிரீத்", "Harpreet"], ["சுரேந்தர் சிங்", "Surender Singh"], ["நரேந்திர மோடி", "Narendra Modi"],
  ["முகமது அலி", "Mohammed Ali"], ["ஃபாத்திமா", "Fathima"], ["ஜுபைர்", "Zubair"], ["ஜாகிர் உசேன்", "Zakir Hussain"], ["ரஹ்மான்", "Rahman"], ["ஷாஜகான்", "Shahjahan"],
  ["சையத் இப்ராஹிம்", "Syed Ibrahim"], ["ஜோசப்", "Joseph"], ["ஸ்டீபன்", "Stephen"], ["கிறிஸ்டோபர்", "Christopher"], ["ஜெனிஃபர்", "Jennifer"], ["டேவிட்", "David"],
  ["இம்மானுவேல்", "Immanuel"], ["வின்சென்ட்", "Vincent"], ["பெஞ்சமின்", "Benjamin"], ["பீட்டர் பால்", "Peter Paul"], ["மைக்", "Mike"], ["கார்லோஸ்", "Carlos"],
  ["ஜெகதீஷ்", "Jagadeesh"], ["முத்துலட்சுமி", "Muthulakshmi"], ["ஜான்சி ராணி", "Jhansi Rani"], ["கிருபாகரன்", "Kirubakaran"], ["ஸ்ரீகாந்த்", "Srikanth"],
  // not in the list: kept as heard, never turned into a different name
  ["தருணிகா", "Tharunika"], ["கவிநிலா", "Kavinila"], ["தீரன்", "Theeran"], ["ரித்விகா", "Rithvika"], ["ஆருத்ரா", "Aruthra"], ["ஹேமலதா", "Hemalatha"],
  ["Zorawar", "Zorawar"], ["Kenrick", "Kenrick"],
  ["mani kandan", "Manikandan"], ["Kayal Vizhi", "Kayalvizhi"], ["harish kalyan", "Harish Kalyan"], ["Gurpreet Singh", "Gurpreet Singh"], ["Fathima Beevi", "Fathima Beevi"],
]);
run("city-hard", (t) => B.parseCity(t, { known: CITY_KNOWN }), [
  ["Coimbatore la", "Coimbatore"], ["Gandhipuram Coimbatore", "Coimbatore"], ["Kovai Pudur", "Kovaipudur"], ["கோவைப்புதூர்", "Kovaipudur"],
  ["near Coimbatore", "Coimbatore"], ["I am from Erode", "Erode"], ["ஊர் கோவை", "Coimbatore"],
]);
[
  ["Plot number 45 Kamarajar Street Saravanampatti Coimbatore 641035", ["Plot No. 45 Kamarajar Street Saravanampatti", { pincode: "641035", city: "Coimbatore" }]],
  ["old number 12 new number 15 Gandhi Road", ["Old No. 12 New No. 15 Gandhi Road", {}]],
  ["12 Gandhi Road near bus stand", ["12 Gandhi Road Near Bus Stand", {}]],
  ["12 Gandhi Road opposite to temple", ["12 Gandhi Road Opposite to Temple", {}]],
  ["12 Gandhi Road phone 98422 12578", ["12 Gandhi Road", { phone: "9842212578" }]],
].forEach(([t, want]) => check("address-hard", t, addr(t), want));
run("size-hard", size(PLY), [
  ["8 feet length 4 feet width", "8 x 4 ft"], ["length 8 width 4", "8 x 4 ft"], ["eight by four by eighteen mm", "8 x 4 ft"], ["8 into 4 feet sheet", "8 x 4 ft"],
  ["நீளம் 8 அகலம் 4", "8 x 4 ft"],
]);
run("qty-hard", B.parseQty, [["dozen", "12"], ["around 10", "10"], ["10 to 15", "10"], ["ten numbers", "10"], ["15 sheet", "15"]]);
run("yesno-hard", B.parseYesNo, [["of course", "Yes"], ["not now", "No"], ["haan ji", "Yes"], ["yeah sure", "Yes"], ["ok fine", "Yes"]]);
run("command-hard", (t) => B.detectCommand(t), [
  ["go back to the name", { cmd: "change", field: "name" }], ["I want to change the city", { cmd: "change", field: "city" }],
  ["phone number change pannunga", { cmd: "change", field: "phone" }], ["number தப்பு", { cmd: "change", field: "phone" }],
  ["repeat the question", { cmd: "repeat" }], ["come again", { cmd: "repeat" }],
]);
[
  ["BWP ply 18 mm 8 by 4", { req_product_type: "Plywood & MDF", req_product: "Waterproof Plywood", req_size: "8 x 4 ft", est_variant: "18 mm" }],
  ["marine plywood", { req_product_type: "Plywood & MDF", req_product: "Waterproof Plywood" }],
  ["flush door 32 mm", { req_product_type: "Doors", req_product: "Flush Door", est_variant: "32 mm" }],
  ["aluminium louvre window", { req_product_type: "Windows & Doors (Fenesta)", req_product: "Aluminium Window", est_variant: "Louvers" }],
  ["18 mm plywood 8 by 4", { req_product_type: "Plywood & MDF", req_size: "8 x 4 ft", thickness: "18 mm" }],
  ["2 flush doors 7 by 3 teak", { req_product_type: "Doors", req_product: "Flush Door", est_qty: "2", req_size: "7 x 3 ft", req_colour: "Teak" }],
  ["teak door", { req_product_type: "Doors", req_colour: "Teak" }],
  ["oak wood", { req_product_type: "Timber", req_product: "Oak Wood" }],
  ["veneer door walnut 32 mm", { req_product_type: "Doors", req_product: "Veneer Door", est_variant: "32 mm", req_colour: "Walnut" }],
].forEach(([t, want]) => check("product-line-hard", t, (({ candidates, ...x }) => x)(line(t)), want));
check("product-line-hard", "wpc door white (which one?)", (({ candidates }) => candidates)(line("wpc door white")), ["WPC Door - Plain", "WPC Door - UV Printed", "WPC Door - Painted"]);
[
  ["Customer Ravi, phone 98422 12578, he wants flush doors", { name: "Ravi", phone: "9842212578", products: [{ req_product_type: "Doors", req_product: "Flush Door" }] }],
  ["ரவி, நம்பர் 98422 12578, ஊர் கோவை", { name: "Ravi", phone: "9842212578", city: "Coimbatore" }],
  ["Murugesan Gandhipuram 98422 12578 two flush doors and ten sheets commercial ply", { name: "Murugesan", city: "Gandhipuram", phone: "9842212578",
    products: [{ req_product_type: "Doors", req_product: "Flush Door", est_qty: "2" }, { req_product_type: "Plywood & MDF", req_product: "Commercial Plywood", est_qty: "10" }] }],
].forEach(([t, want]) => check("understand-hard", t, und(t), want));

// ---------------------------------------------------------------- the question on screen decides words that could be anything
const undAt = (step, t) => { const r = B.understand(t, { ...ctx, known: KNOWN, step }); return { found: r.found, guessed: r.guessed, city: r.city, address: r.address, pincode: r.pincode, name: r.name }; };
check("on-question", "city: Madurai 641001", undAt("city", "Madurai 641001"), { found: ["city", "pincode"], guessed: [], city: "Madurai", pincode: "641001" });
check("on-question", "address: Ravi Traders building", undAt("address", "Ravi Traders building"), { found: ["address"], guessed: [], address: "Ravi Traders Building" });
check("on-question", "phone: Ravi 98422 12578 (name only guessed)", undAt("phone", "Ravi 98422 12578").guessed, ["name"]);
check("shop-name", "Sri Murugan Timbers", undAt("name", "Sri Murugan Timbers"), { found: ["name"], guessed: [], name: "Sri Murugan Timbers" });
check("shop-name", "Ganesh Plywoods Coimbatore 98422 12578", (({ found, name, city }) => ({ found, name, city }))(B.understand("Ganesh Plywoods Coimbatore 98422 12578", { ...ctx, step: "name" })),
  { found: ["name", "phone", "city"], name: "Ganesh Plywoods", city: "Coimbatore" });
check("shop-name", "Royal Interiors needs 10 sheets commercial ply", (({ name, products }) => ({ name, n: products.length }))(B.understand("Royal Interiors needs 10 sheets commercial ply", { ...ctx, step: "name" })),
  { name: "Royal Interiors", n: 1 });

// ---------------------------------------------------------------- things that are NOT answers (must not be taken as one)
run("not-a-name", B.parseName, [["hmm", "ERROR"], ["uh", "ERROR"], ["wait a minute", "ERROR"], ["one second please", "ERROR"], ["let me check", "ERROR"],
  ["sorry what did you say", "ERROR"], ["i don't know", "ERROR"], ["can you hear me", "ERROR"], ["hello how are you", "ERROR"]]);
run("not-a-colour", (t) => B.parseColour(t, { choices: COMMON }), [["ok", "ERROR"], ["the", "ERROR"], ["wait a minute", "ERROR"], ["hello how are you", "ERROR"]]);
for (const t of ["hello how are you", "can you hear me", "testing one two three", "what is the price", "i don't know", "wait a minute"]) {
  check("not-an-order", t, B.understand(t, ctx).found, []);
  check("not-a-command", t, B.detectCommand(t), null);
  check("not-a-product", t, B.matchProduct(t, { catalog }).product, null);
}

// ---------------------------------------------------------------- numbers said many ways (generated)
const EN = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen",
  "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const say = (n) => (n < 20 ? EN[n] : TENS[Math.floor(n / 10)] + (n % 10 ? " " + EN[n % 10] : ""));
for (let n = 1; n <= 99; n++) check("qty-words", say(n), val(B.parseQty(say(n))), String(n));
const TA_U = ["", "ஒன்று", "இரண்டு", "மூன்று", "நான்கு", "ஐந்து", "ஆறு", "ஏழு", "எட்டு", "ஒன்பது"];
const TA_T = { 2: "இருபத்து", 3: "முப்பத்து", 4: "நாற்பத்து", 5: "ஐம்பத்து", 6: "அறுபத்து", 7: "எழுபத்து", 8: "எண்பத்து", 9: "தொண்ணூற்று" };
for (let t = 2; t <= 9; t++) for (let u = 1; u <= 9; u++) check("qty-tamil", `${TA_T[t]} ${TA_U[u]}`, val(B.parseQty(`${TA_T[t]} ${TA_U[u]}`)), String(t * 10 + u));
for (let n = 6000000000; n < 6000000000 + 1; n++) { /* keep shape */ }
for (const d of ["6123456789", "7012345678", "8899001122", "9000000001", "9876501234"]) {
  const spoken = d.split("").map((c) => EN[+c]).join(" ");
  check("phone-words", spoken, val(B.parsePhone(spoken)), d);
  check("phone-groups", d.slice(0, 5) + " " + d.slice(5), val(B.parsePhone(d.slice(0, 5) + " " + d.slice(5))), d);
}

// ---------------------------------------------------------------- the whole catalogue, every town, every name (generated)
const sellable = catalog.products.filter((p) => catalog.categories.find((c) => c.id === p.category_id && !/^charges?$/i.test(c.name)));
for (const p of sellable) {
  const c = catalog.categories.find((x) => x.id === p.category_id).name;
  check("every-product", p.name, prod(p.name), p.name);
  check("every-product-in-type", `${p.name} (in ${c})`, prod(p.name, c), p.name);
  if (p.name_ta) check("every-product-tamil", p.name_ta, prod(p.name_ta), p.name);
  check("every-product-line", `5 ${p.name}`, line(`5 ${p.name}`).req_product, p.name);
  for (const v of p.variants) {
    check("every-type", `${p.name}: ${v.name}`, val(B.parseVariant(v.name, { variants: p.variants })), v.name);
    const mm = v.name.match(/^(\d+(?:\.\d+)?) mm$/);
    if (mm && Number.isInteger(+mm[1]) && +mm[1] < 100) {
      check("every-type-words", `${p.name}: ${say(+mm[1])} mm`, val(B.parseVariant(`${say(+mm[1])} mm`, { variants: p.variants })), v.name);
      check("every-type-millimetre", `${p.name}: ${mm[1]} millimetre`, val(B.parseVariant(`${mm[1]} millimetre`, { variants: p.variants })), v.name);
    }
  }
  for (const [a, b] of p.options?.sizes || []) {
    const ch = choices(p.options.sizes);
    const want = `${a} x ${b} ft`;
    check("every-size", `${p.name}: ${a} by ${b}`, val(B.parseSize(`${a} by ${b}`, { choices: ch })), want);
    check("every-size-reversed", `${p.name}: ${b} by ${a}`, val(B.parseSize(`${b} by ${a}`, { choices: ch })), want);
    if (Number.isInteger(a) && Number.isInteger(b)) check("every-size-words", `${p.name}: ${say(a)} by ${say(b)} feet`, val(B.parseSize(`${say(a)} by ${say(b)} feet`, { choices: ch })), want);
  }
}
const TA_SMALL = { 2: "ரெண்டு", 3: "மூணு", 4: "நாலு", 5: "அஞ்சு", 6: "ஆறு", 7: "ஏழு", 8: "எட்டு", 9: "ஒன்பது", 10: "பத்து" };
for (const [a, b] of [[8, 4], [8, 3], [7, 4], [7, 3], [6, 4], [6, 3]]) {
  check("size-tamil", `${TA_SMALL[a]}க்கு ${TA_SMALL[b]}`, val(B.parseSize(`${TA_SMALL[a]}க்கு ${TA_SMALL[b]}`, { choices: PLY })), `${a} x ${b} ft`);
  check("size-tamil", `${TA_SMALL[a]} அடிக்கு ${TA_SMALL[b]} அடி`, val(B.parseSize(`${TA_SMALL[a]} அடிக்கு ${TA_SMALL[b]} அடி`, { choices: PLY })), `${a} x ${b} ft`);
}
const COLOUR_TA = { White: "வெள்ளை", Black: "கருப்பு", Red: "சிவப்பு", Green: "பச்சை", Blue: "நீலம்", Yellow: "மஞ்சள்", Brown: "பழுப்பு", Grey: "சாம்பல்",
  Teak: "தேக்கு", Maroon: "அரக்கு", Ivory: "தந்தம்" };
for (const c of COMMON) {
  check("every-colour", c.value, val(B.parseColour(c.value, { choices: COMMON })), c.value);
  check("every-colour", `${c.value} colour`, val(B.parseColour(`${c.value} colour`, { choices: COMMON })), c.value);
  if (COLOUR_TA[c.value]) check("every-colour-tamil", COLOUR_TA[c.value], val(B.parseColour(COLOUR_TA[c.value], { choices: COMMON })), c.value);
}
const places = fs.readFileSync(path.join(here, "..", "app", "static", "js", "voicedata.js"), "utf8").split("export const PLACES = lines(`")[1].split("`")[0]
  .split("\n").map((l) => l.trim()).filter(Boolean).map((l) => l.split("|").filter((x) => !x.startsWith("@")));
for (const names of places) for (const a of names) check("every-town", a, val(B.parseCity(a)), names[0]);
for (const names of places) check("every-town-from", `from ${names[0]}`, val(B.parseCity(`from ${names[0]}`)), names[0]);
const nameList = fs.readFileSync(path.join(here, "..", "app", "static", "js", "voicedata.js"), "utf8").split("export const NAMES = list(`")[1].split("`")[0]
  .split(/\s+/).filter(Boolean).map((n) => n.split("/")[0]);
for (const n of nameList) {
  check("every-name", n.toLowerCase(), val(B.parseName(n.toLowerCase())), n);
  check("every-name-said", `my name is ${n}`, val(B.parseName(`my name is ${n}`)), n);
}
// mobile numbers: 300 random ones, each said five ways
let seed = 7;
const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
const TA_D = ["பூஜ்யம்", "ஒன்னு", "ரெண்டு", "மூணு", "நாலு", "அஞ்சு", "ஆறு", "ஏழு", "எட்டு", "ஒன்பது"];
for (let k = 0; k < 300; k++) {
  const d = String(6 + Math.floor(rnd() * 4)) + Array.from({ length: 9 }, () => Math.floor(rnd() * 10)).join("");
  const styles = [
    d, `${d.slice(0, 5)} ${d.slice(5)}`, `+91 ${d.slice(0, 5)}-${d.slice(5)}`,
    d.split("").map((c) => EN[+c]).join(" "),
    d.split("").map((c) => TA_D[+c]).join(" "),
  ];
  for (const st of styles) check("phone-random", st, val(B.parsePhone(st)), d);
}
// quantities said in words, 1 … 199
for (let n = 100; n < 200; n++) {
  const w = `one hundred${n % 100 ? " and " + say(n % 100) : ""}`;
  check("qty-hundreds", w, val(B.parseQty(w)), String(n));
}

console.log(`voice understanding: ${pass} of ${pass + fails.length} understood correctly`);
if (fails.length) { console.log(fails.map((f) => "  ✗ " + f).join("\n")); process.exit(1); }
