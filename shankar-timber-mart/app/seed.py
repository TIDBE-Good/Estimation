"""Initial catalogue from the Shankar Timber Mart business catalogue.

IMPORTANT: no prices are seeded. The admin sets every price / price range.
GST rates and HSN codes are seeded as commonly applicable defaults (GST 2.0, 22-Sep-2025)
and are editable by the admin — please confirm them with your tax consultant.
"""
import json

from .util import now_str

PLY_SIZES = [[8, 4], [8, 3], [7, 4], [7, 3], [6, 4], [6, 3]]
DOOR_SIZES = [[7, 3], [7, 3.5], [7, 2.5], [6.75, 2.75], [6.5, 3], [6.5, 2.5]]
PLY_BRANDS = ["Centuryply", "Greenply", "Other"]
TIMBER_OPTS = {"Grade": ["Premium", "Standard"],
               "Treatment": ["Seasoned", "Kiln dried", "Anti-termite treated", "Raw"]}

# (category, tamil, icon, kind, [products])
# product: name, tamil, subcategory, unit, basis, hsn, gst, variants, options, keywords, mode
CATALOGUE = [
    ("Timber", "மரம்", "logs", "goods", [
        ("Mahogany", "மகோகனி", "Hardwood", "pcs", "cft", "4407", 18, [], TIMBER_OPTS, "mahagony mahogani", "fixed"),
        ("Malaysian White Sal", "மலேசியன் வெள்ளை சால்", "Hardwood", "pcs", "cft", "4407", 18, [], TIMBER_OPTS,
         "sal white sal malaysian", "fixed"),
        ("Red Meranti (Malaysian)", "சிவப்பு மெராண்டி", "Hardwood", "pcs", "cft", "4407", 18, [], TIMBER_OPTS,
         "meranti red meranti", "fixed"),
        ("Padauk Wood", "படாக் மரம்", "Hardwood", "pcs", "cft", "4407", 18, [], TIMBER_OPTS, "padauk padouk padak",
         "fixed"),
        ("Burma Teak", "பர்மா தேக்கு", "Hardwood", "pcs", "cft", "4407", 18, [], TIMBER_OPTS,
         "teak burma teak thekku", "fixed"),
        ("African Teak", "ஆப்பிரிக்க தேக்கு", "Hardwood", "pcs", "cft", "4407", 18, [], TIMBER_OPTS,
         "teak african teak thekku", "fixed"),
        ("Pine Wood", "பைன் மரம்", "Softwood", "pcs", "cft", "4407", 18, [], TIMBER_OPTS, "pine", "fixed"),
        ("Maple Wood", "மேப்பிள் மரம்", "Softwood", "pcs", "cft", "4407", 18, [], TIMBER_OPTS, "maple", "fixed"),
        ("Beech Wood", "பீச் மரம்", "Softwood", "pcs", "cft", "4407", 18, [], TIMBER_OPTS, "beech beach", "fixed"),
        ("White Ash Wood", "வெள்ளை ஆஷ் மரம்", "Softwood", "pcs", "cft", "4407", 18, [], TIMBER_OPTS, "ash white ash",
         "fixed"),
        ("Oak Wood", "ஓக் மரம்", "Softwood", "pcs", "cft", "4407", 18, [], TIMBER_OPTS, "oak", "fixed"),
    ]),
    ("Plywood & MDF", "ஒட்டுப்பலகை & MDF", "layers", "goods", [
        ("Commercial Plywood", "கமர்ஷியல் பிளைவுட்", "Plywood", "sheet", "sqft", "4412", 18,
         ["4 mm", "6 mm", "9 mm", "12 mm", "16 mm", "18 mm", "19 mm", "25 mm"],
         {"sizes": PLY_SIZES, "Brand": PLY_BRANDS, "Grade": ["MR", "BWR"]}, "commercial ply mr ply", "fixed"),
        ("Waterproof Plywood", "நீர்புகா பிளைவுட்", "Plywood", "sheet", "sqft", "4412", 18,
         ["4 mm", "6 mm", "9 mm", "12 mm", "16 mm", "18 mm", "19 mm", "25 mm"],
         {"sizes": PLY_SIZES, "Brand": PLY_BRANDS, "Grade": ["BWP (IS 710 Marine)", "BWP (IS 303)"]},
         "waterproof water proof bwp marine ply", "fixed"),
        ("PVC Plywood", "PVC பிளைவுட்", "Plywood", "sheet", "sqft", "3921", 18,
         ["6 mm", "9 mm", "12 mm", "16 mm", "18 mm"],
         {"sizes": PLY_SIZES, "Colour": ["White", "Ivory", "Wood finish"]}, "pvc board pvc ply foam board", "fixed"),
        ("Rubberwood Plywood", "ரப்பர்வுட் பிளைவுட்", "Plywood", "sheet", "sqft", "4412", 18,
         ["12 mm", "18 mm", "25 mm"],
         {"sizes": PLY_SIZES, "Type": ["Finger joint", "Full stave"]}, "rubberwood rubber wood board", "fixed"),
        ("Flexi Plywood", "ஃப்ளெக்ஸி பிளைவுட்", "Plywood", "sheet", "sqft", "4412", 18,
         ["3 mm", "4 mm", "5 mm", "6 mm", "8 mm"],
         {"sizes": PLY_SIZES, "Bend": ["Long grain", "Cross grain"]}, "flexi flexible bending ply", "fixed"),
        ("Film Faced Shuttering Plywood", "ஷட்டரிங் பிளைவுட்", "Plywood", "sheet", "sqft", "4412", 18,
         ["12 mm", "15 mm", "18 mm"],
         {"sizes": PLY_SIZES, "Film": ["Brown film", "Black film"]}, "shuttering film faced centring", "fixed"),
        ("Russian Birch Plywood", "ரஷ்யன் பிர்ச் பிளைவுட்", "Plywood", "sheet", "sqft", "4412", 18,
         ["6 mm", "9 mm", "12 mm", "15 mm", "18 mm"],
         {"sizes": [[8, 4], [5, 5]], "Grade": ["B/BB", "BB/CP", "CP/CP"]}, "birch russian birch baltic", "fixed"),
        ("Prelam MDF Board", "பிரீலாம் MDF போர்டு", "MDF", "sheet", "sqft", "4411", 18,
         ["8 mm", "12 mm", "18 mm", "25 mm"],
         {"sizes": PLY_SIZES, "Finish": ["Plain white", "Wood grain", "Solid colour", "Matt", "Gloss"]},
         "prelam pre laminated mdf", "fixed"),
        ("Plain MDF Board", "பிளைன் MDF போர்டு", "MDF", "sheet", "sqft", "4411", 18,
         ["2.5 mm", "6 mm", "9 mm", "12 mm", "18 mm", "25 mm"],
         {"sizes": PLY_SIZES, "Grade": ["Interior", "HDHMR", "Exterior"]}, "plain mdf hdhmr", "fixed"),
        ("Decorative Laminate", "அலங்கார லேமினேட்", "Laminates & Veneers", "sheet", "unit", "4823", 18,
         ["0.8 mm", "1 mm", "1.25 mm"],
         {"Brand": ["Century Laminates", "Royale Touche", "Merino", "Euro Pratik", "Gloirio", "Other"],
          "Finish": ["Matt", "Gloss", "Suede", "Textured"]}, "laminate sunmica mica sheet", "fixed"),
        ("Decorative Veneer", "அலங்கார வெனீர்", "Laminates & Veneers", "sheet", "unit", "4408", 18, [],
         {"Brand": ["Ranger", "Prova", "Century", "Other"], "Type": ["Natural", "Recon", "Smoked"]},
         "veneer recon veneer", "fixed"),
    ]),
    ("Doors", "கதவுகள்", "door", "goods", [
        ("Veneer Door", "வெனீர் கதவு", "Doors", "nos", "sqft", "4418", 18, ["30 mm", "32 mm", "35 mm"],
         {"sizes": DOOR_SIZES, "Finish": ["Teak", "Walnut", "Oak", "Natural"]}, "veneer door", "fixed"),
        ("Laminate Door", "லேமினேட் கதவு", "Doors", "nos", "sqft", "4418", 18, ["30 mm", "32 mm", "35 mm"],
         {"sizes": DOOR_SIZES, "Finish": ["Matt", "Gloss", "Textured"]}, "lam door laminate door laminated",
         "fixed"),
        ("Veneer Foil Door", "வெனீர் ஃபாயில் கதவு", "Doors", "nos", "sqft", "4418", 18, ["30 mm", "32 mm"],
         {"sizes": DOOR_SIZES}, "foil door veneer foil", "fixed"),
        ("Membrane Door", "மெம்பிரேன் கதவு", "Doors", "nos", "sqft", "4418", 18, ["30 mm", "32 mm"],
         {"sizes": DOOR_SIZES, "Design": ["Panel design", "Groove design", "Custom"]}, "membrane door", "fixed"),
        ("Printed Door", "பிரிண்டட் கதவு", "Doors", "nos", "sqft", "4418", 18, ["30 mm", "32 mm"],
         {"sizes": DOOR_SIZES}, "printed door digital print", "fixed"),
        ("Flush Door", "ஃப்ளஷ் கதவு", "Doors", "nos", "sqft", "4418", 18, ["30 mm", "32 mm", "35 mm"],
         {"sizes": DOOR_SIZES, "Grade": ["Commercial", "BWP waterproof"]}, "flush door", "fixed"),
        ("WPC Door - Plain", "WPC கதவு - பிளைன்", "WPC", "nos", "sqft", "3925", 18, ["30 mm"],
         {"sizes": DOOR_SIZES, "Colour": ["White", "Ivory", "Grey"]}, "wpc door plain bathroom door", "fixed"),
        ("WPC Door - UV Printed", "WPC கதவு - UV பிரிண்ட்", "WPC", "nos", "sqft", "3925", 18, ["30 mm"],
         {"sizes": DOOR_SIZES}, "wpc door uv printed", "fixed"),
        ("WPC Door - Painted", "WPC கதவு - பெயிண்டட்", "WPC", "nos", "sqft", "3925", 18, ["30 mm"],
         {"sizes": DOOR_SIZES, "Colour": ["As per shade card"]}, "wpc door painted", "fixed"),
        ("WPC Door Frame", "WPC கதவு சட்டம்", "WPC", "pcs", "rft", "3925", 18,
         ["3 x 2 in", "4 x 2 in", "4 x 2.5 in", "5 x 2.5 in"], {"Colour": ["White", "Ivory", "Wood finish"]},
         "wpc frame door frame chowkat", "fixed"),
    ]),
    ("Windows & Doors (Fenesta)", "ஜன்னல் & கதவுகள்", "window", "goods", [
        ("UPVC Window", "UPVC ஜன்னல்", "UPVC", "nos", "sqft", "3925", 18,
         ["Slider", "Casement", "Tilt & Turn", "Combination", "Villa", "Bay", "Glass to Glass"],
         {"Glass": ["5 mm clear", "Toughened", "Frosted", "Double glazed (DGU)"],
          "Colour": ["White", "Woodgrain", "Black", "Grey"], "Mesh": ["Without mesh", "With mosquito mesh"]},
         "upvc window fenesta", "fixed"),
        ("Aluminium Window", "அலுமினியம் ஜன்னல்", "Aluminium", "nos", "sqft", "7610", 18,
         ["Slider", "Casement", "Tilt & Turn", "Louvers"],
         {"Glass": ["5 mm clear", "Toughened", "Frosted", "Double glazed (DGU)"],
          "Colour": ["Black", "Grey", "Bronze", "White", "Woodgrain"]}, "aluminium aluminum window louver louvre",
         "fixed"),
        ("UPVC Door", "UPVC கதவு", "Doors", "nos", "sqft", "3925", 18, ["Slider", "Casement", "French"],
         {"Glass": ["Toughened", "Frosted", "Double glazed (DGU)"], "Colour": ["White", "Woodgrain", "Grey"]},
         "upvc door sliding door", "fixed"),
        ("Aluminium Door", "அலுமினியம் கதவு", "Doors", "nos", "sqft", "7610", 18, ["Slider", "Casement", "Folding"],
         {"Glass": ["Toughened", "Frosted", "Double glazed (DGU)"], "Colour": ["Black", "Grey", "Bronze"]},
         "aluminium door aluminum door", "fixed"),
        ("Hybrid Material Door", "ஹைப்ரிட் கதவு", "Doors", "nos", "sqft", "4418", 18, [],
         {"Finish": ["Wood + Aluminium", "Wood + UPVC"]}, "hybrid door", "fixed"),
        ("Engineered Wooden Door", "என்ஜினியர்டு மர கதவு", "Doors", "nos", "sqft", "4418", 18, [],
         {"Finish": ["Veneer", "Laminate", "PU paint"]}, "engineered wood door", "fixed"),
    ]),
    ("Modular Interiors", "மாடுலர் உள்அலங்காரம்", "sofa", "goods", [
        ("Modular Kitchen", "மாடுலர் சமையலறை", "Interiors", "nos", "sqft", "9403", 18, [],
         {"Material": ["BWP Plywood", "HDHMR", "MDF"], "Finish": ["Laminate", "Acrylic", "PU", "Membrane", "Veneer"],
          "Hardware": ["Standard", "Premium soft-close"], "Layout": ["Straight", "L-shape", "U-shape", "Parallel", "Island"]},
         "kitchen modular kitchen", "range"),
        ("Wardrobe", "அலமாரி", "Interiors", "nos", "sqft", "9403", 18, [],
         {"Material": ["BWP Plywood", "HDHMR", "MDF"], "Finish": ["Laminate", "Acrylic", "PU", "Membrane", "Veneer"],
          "Shutter": ["Hinged", "Sliding"]}, "wardrobe almirah cupboard", "range"),
        ("TV Unit", "TV யூனிட்", "Interiors", "nos", "sqft", "9403", 18, [],
         {"Material": ["BWP Plywood", "HDHMR", "MDF"], "Finish": ["Laminate", "Acrylic", "PU", "Veneer"]},
         "tv unit television unit", "range"),
        ("Turnkey Home Interiors", "முழு வீட்டு உள்அலங்காரம்", "Turnkey", "project", "unit", "9403", 18, [],
         {"Scope": ["1 BHK", "2 BHK", "3 BHK", "Villa", "Custom"]}, "turnkey home interior full house", "range"),
        ("Turnkey Office Interiors", "அலுவலக உள்அலங்காரம்", "Turnkey", "project", "unit", "9403", 18, [],
         {"Scope": ["Cabin", "Workstations", "Full office", "Custom"]}, "turnkey office interior", "range"),
    ]),
    ("Timber Services", "மர சேவைகள்", "saw", "service", [
        ("Timber Cutting", "மரம் அறுத்தல்", "Services", "pcs", "cft", "9988", 18, [], {},
         "cutting sawing cut saw", "range"),
        ("Planing", "இழைத்தல்", "Services", "pcs", "rft", "9988", 18, [], {"Sides": ["1 side", "2 sides", "4 sides"]},
         "planing planning plane smoothing", "range"),
        ("Door Making", "கதவு செய்தல்", "Services", "nos", "unit", "9988", 18, [], {},
         "door making door work", "range"),
        ("Door Frame Making", "கதவு சட்டம் செய்தல்", "Services", "pcs", "rft", "9988", 18, [], {},
         "door frame making chowkat", "range"),
        ("Window Frame Making", "ஜன்னல் சட்டம் செய்தல்", "Services", "pcs", "rft", "9988", 18, [], {},
         "window frame making", "range"),
    ]),
    ("Charges", "கட்டணங்கள்", "truck", "service", [
        ("Transportation", "போக்குவரத்து", "Charges", "trip", "unit", "", 18, [], {},
         "transport transportation delivery lorry vehicle freight", "range"),
        ("Loading / Unloading", "ஏற்றுதல் / இறக்குதல்", "Charges", "trip", "unit", "", 18, [], {},
         "loading unloading load unload coolie", "range"),
        ("Labour", "கூலி", "Charges", "day", "unit", "", 18, [], {}, "labour labor worker carpenter", "range"),
        ("Installation", "நிறுவுதல்", "Charges", "nos", "unit", "", 18, [], {}, "installation install fitting fixing",
         "range"),
        ("Other Charges", "இதர கட்டணங்கள்", "Charges", "nos", "unit", "", 18, [], {}, "other misc extra", "range"),
    ]),
]


def seed_catalogue(conn):
    ts = now_str()
    for c_order, (cname, cta, icon, kind, products) in enumerate(CATALOGUE):
        cur = conn.execute("SELECT id FROM categories WHERE name = ?", (cname,)).fetchone()
        if cur:
            cid = cur[0]
        else:
            cid = conn.execute(
                "INSERT INTO categories(name, name_ta, icon, kind, sort_order, created_at) VALUES (?,?,?,?,?,?)",
                (cname, cta, icon, kind, c_order, ts)).lastrowid
        for p_order, (name, ta, sub, unit, basis, hsn, gst, variants, opts, kw, mode) in enumerate(products):
            if conn.execute("SELECT 1 FROM products WHERE category_id = ? AND name = ?", (cid, name)).fetchone():
                continue
            pid = conn.execute(
                "INSERT INTO products(category_id, name, name_ta, subcategory, unit, pricing_basis, price_mode, hsn,"
                " gst_rate, options_json, keywords, sort_order, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (cid, name, ta, sub, unit, basis, mode, hsn, gst, json.dumps(opts), kw, p_order, ts)).lastrowid
            for v_order, vname in enumerate(variants):
                conn.execute("INSERT INTO variants(product_id, name, sort_order) VALUES (?,?,?)",
                             (pid, vname, v_order))
