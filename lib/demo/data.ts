// What the public demo is made of (scripts/seed-demo.ts, lib/demo/open-cycle.ts), in Italian and in
// English: the same group in both, so the two demos tell the same story.
// Everyone and everything here is invented; addresses end in example.com.
// Pure, so lib/demo/data.test.ts can check it without a database.

export type DemoLocale = "it" | "en";
export const DEMO_LOCALES: readonly DemoLocale[] = ["it", "en"];

type Text = Record<DemoLocale, string>;
const tx = (it: string, en: string): Text => ({ it, en });

export function demoLocale(raw: string | undefined): DemoLocale {
  const value = raw?.trim() || "en";
  if (!DEMO_LOCALES.includes(value as DemoLocale)) throw new Error(`DEMO_LOCALE must be one of ${DEMO_LOCALES.join(", ")}`);
  return value as DemoLocale;
}

/** The two people a visitor enters as; the addresses are in lib/auth/plugins.ts. */
export const DEMO_ADMIN: Text = tx("Anna Ferri", "Anna Fletcher");
export const DEMO_MEMBER: Text = tx("Sofia Marchi", "Sophie Marsh");

/**
 * The other members. `habit` is how many of ten cycles they order in, which is
 * what makes the statistics look like a group and not like a table.
 */
export const DEMO_OTHERS: { name: Text; role: "attivi" | "utenti"; habit: number; referent?: boolean }[] = [
  { name: tx("Marco Galli", "Mark Gale"), role: "attivi", habit: 9, referent: true },
  { name: tx("Giulia Conti", "Julia Cole"), role: "attivi", habit: 9 },
  { name: tx("Luca Moretti", "Luke Morris"), role: "attivi", habit: 8 },
  { name: tx("Elena Riva", "Helen Rivers"), role: "attivi", habit: 8 },
  { name: tx("Davide Fontana", "David Fowler"), role: "attivi", habit: 7 },
  { name: tx("Chiara Villa", "Clare Vincent"), role: "utenti", habit: 8 },
  { name: tx("Paolo Serra", "Paul Sears"), role: "utenti", habit: 7 },
  { name: tx("Marta Colombo", "Martha Coleman"), role: "utenti", habit: 7 },
  { name: tx("Andrea Longo", "Andrew Long"), role: "utenti", habit: 6 },
  { name: tx("Silvia Greco", "Sylvia Grant"), role: "utenti", habit: 6 },
  { name: tx("Matteo Rinaldi", "Matthew Reynolds"), role: "utenti", habit: 6 },
  { name: tx("Francesca Bruno", "Frances Brown"), role: "utenti", habit: 5 },
  { name: tx("Simone Caruso", "Simon Carter"), role: "utenti", habit: 5 },
  { name: tx("Valentina Leone", "Valerie Lyons"), role: "utenti", habit: 5 },
  { name: tx("Roberto Neri", "Robert Nash"), role: "utenti", habit: 4 },
  { name: tx("Ilaria Costa", "Hilary Coast"), role: "utenti", habit: 4 },
  { name: tx("Giorgio Bassi", "George Bass"), role: "utenti", habit: 4 },
  { name: tx("Laura Pini", "Laura Pine"), role: "utenti", habit: 3 },
  { name: tx("Stefano Monti", "Stephen Mount"), role: "utenti", habit: 3 },
  { name: tx("Beatrice Sala", "Beatrice Hall"), role: "utenti", habit: 2 },
  { name: tx("Nicola Ferraro", "Nicholas Farrow"), role: "utenti", habit: 2 },
  { name: tx("Teresa Gatti", "Teresa Gates"), role: "utenti", habit: 1 },
  { name: tx("Enrico Valle", "Henry Vale"), role: "utenti", habit: 0 },
];

/** Invented like the name it comes from. */
export const demoEmail = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`;

/** Admin, member and the others, in the order the seed writes them. */
export const DEMO_HABITS: readonly number[] = [7, 9, ...DEMO_OTHERS.map((m) => m.habit)];

export const DEMO_SHIPPING_CENTS = 150;

export type SupplierKey = "farm" | "bakery" | "dairy" | "honey" | "mill" | "citrus";

export const DEMO_SUPPLIERS: Record<SupplierKey, { name: Text; category: Text; email: string; notes: Text }> = {
  farm: { name: tx("Cascina Verdeluna", "Greenmoon Farm"), category: tx("Frutta e verdura", "Fruit & veg"), email: "ordini@verdeluna.example.com", notes: tx("Consegna il giovedì mattina", "Delivers on Thursday morning") },
  bakery: { name: tx("Forno Tre Spighe", "Three Ears Bakery"), category: tx("Pane e forno", "Bakery"), email: "ordini@trespighe.example.com", notes: tx("Ordine entro il martedì", "Orders by Tuesday") },
  dairy: { name: tx("Caseificio Alpe Chiara", "Clear Alp Dairy"), category: tx("Formaggi", "Cheese"), email: "ordini@alpechiara.example.com", notes: tx("Pezzi a peso variabile", "Pieces vary in weight") },
  honey: { name: tx("Apicoltura Colle Fiorito", "Bloom Hill Honey"), category: tx("Dispensa", "Pantry"), email: "ordini@collefiorito.example.com", notes: tx("Una consegna al mese", "One delivery a month") },
  mill: { name: tx("Mulino del Borgo", "Village Mill"), category: tx("Dispensa", "Pantry"), email: "ordini@mulinoborgo.example.com", notes: tx("Sconto oltre i 20 kg", "Discount over 20 kg") },
  citrus: { name: tx("Agrumi Costa Serena", "Calm Coast Citrus"), category: tx("Frutta e verdura", "Fruit & veg"), email: "ordini@costaserena.example.com", notes: tx("Da novembre ad aprile", "November to April") },
};

const VEG = tx("Verdura", "Vegetables");
const FRUIT = tx("Frutta", "Fruit");
const BREAD = tx("Pane e forno", "Bakery");
const CHEESE = tx("Formaggi", "Cheese");
const PANTRY = tx("Dispensa", "Pantry");
const PCS = tx("pz", "pcs");
const KG = tx("kg", "kg");

export type DemoProduct = {
  supplier: SupplierKey;
  name: Text;
  format: Text;
  unit: Text;
  price: number;
  category: Text;
  emoji: string;
  /** How often it ends up in a basket, against the others of the cycle. */
  appeal: number;
};

const p = (supplier: SupplierKey, name: Text, format: Text, unit: Text, price: number, category: Text, emoji: string, appeal: number): DemoProduct =>
  ({ supplier, name, format, unit, price, category, emoji, appeal });

export const DEMO_PRODUCTS: DemoProduct[] = [
  p("farm", tx("Cassetta mista di verdura", "Mixed veg box"), tx("5 kg", "5 kg"), PCS, 14, VEG, "🥕", 9),
  p("farm", tx("Zucca Delica", "Delica squash"), tx("al kg", "per kg"), KG, 2.4, VEG, "🎃", 6),
  p("farm", tx("Cavolo nero", "Tuscan kale"), tx("mazzo 500 g", "bunch 500 g"), PCS, 2.2, VEG, "🥬", 6),
  p("farm", tx("Broccoli", "Broccoli"), tx("al kg", "per kg"), KG, 3.2, VEG, "🥦", 7),
  p("farm", tx("Patate di montagna", "Mountain potatoes"), tx("sacchetto 3 kg", "3 kg bag"), PCS, 4.8, VEG, "🥔", 8),
  p("farm", tx("Cipolle rosse", "Red onions"), tx("al kg", "per kg"), KG, 2.1, VEG, "🧅", 5),
  p("farm", tx("Finocchi", "Fennel"), tx("al kg", "per kg"), KG, 2.7, VEG, "🌿", 4),
  p("farm", tx("Mele Renetta", "Russet apples"), tx("2 kg", "2 kg"), PCS, 4.6, FRUIT, "🍎", 8),
  p("farm", tx("Pere Abate", "Abate pears"), tx("2 kg", "2 kg"), PCS, 5.2, FRUIT, "🍐", 5),
  p("citrus", tx("Arance Tarocco", "Blood oranges"), tx("cassetta 5 kg", "5 kg crate"), PCS, 11.5, FRUIT, "🍊", 9),
  p("citrus", tx("Limoni non trattati", "Untreated lemons"), tx("1 kg", "1 kg"), PCS, 3.4, FRUIT, "🍋", 7),
  p("citrus", tx("Clementine", "Clementines"), tx("3 kg", "3 kg"), PCS, 7.5, FRUIT, "🍊", 8),
  p("citrus", tx("Pompelmi rosa", "Pink grapefruit"), tx("2 kg", "2 kg"), PCS, 5, FRUIT, "🍊", 3),
  p("bakery", tx("Pane integrale a lievito madre", "Wholemeal sourdough"), tx("1 kg", "1 kg"), PCS, 5.5, BREAD, "🍞", 9),
  p("bakery", tx("Pane ai semi", "Seeded loaf"), tx("700 g", "700 g"), PCS, 4.9, BREAD, "🥖", 6),
  p("bakery", tx("Focaccia alle olive", "Olive focaccia"), tx("teglia 600 g", "600 g tray"), PCS, 6, BREAD, "🫓", 7),
  p("bakery", tx("Grissini stirati", "Breadsticks"), tx("300 g", "300 g"), PCS, 3.6, BREAD, "🥖", 4),
  p("bakery", tx("Biscotti di frolla", "Shortbread biscuits"), tx("400 g", "400 g"), PCS, 5.8, BREAD, "🍪", 5),
  p("dairy", tx("Toma di montagna", "Mountain toma"), tx("400 g circa", "about 400 g"), PCS, 7.2, CHEESE, "🧀", 8),
  p("dairy", tx("Ricotta fresca", "Fresh ricotta"), tx("500 g", "500 g"), PCS, 4.2, CHEESE, "🧀", 6),
  p("dairy", tx("Formaggio stagionato 18 mesi", "18-month aged cheese"), tx("500 g circa", "about 500 g"), PCS, 11.8, CHEESE, "🧀", 6),
  p("dairy", tx("Burro di malga", "Alpine butter"), tx("250 g", "250 g"), PCS, 4.5, CHEESE, "🧈", 5),
  p("dairy", tx("Yogurt intero", "Whole-milk yogurt"), tx("500 g", "500 g"), PCS, 2.9, CHEESE, "🥛", 5),
  p("honey", tx("Miele millefiori", "Wildflower honey"), tx("500 g", "500 g"), PCS, 8.5, PANTRY, "🍯", 7),
  p("honey", tx("Miele di castagno", "Chestnut honey"), tx("500 g", "500 g"), PCS, 9, PANTRY, "🍯", 4),
  p("honey", tx("Polline", "Bee pollen"), tx("200 g", "200 g"), PCS, 9.5, PANTRY, "🌼", 2),
  p("mill", tx("Farina tipo 1", "Stoneground flour"), tx("5 kg", "5 kg"), PCS, 8.9, PANTRY, "🌾", 7),
  p("mill", tx("Ceci", "Chickpeas"), tx("1 kg", "1 kg"), PCS, 4.4, PANTRY, "🫘", 5),
  p("mill", tx("Lenticchie piccole", "Small lentils"), tx("500 g", "500 g"), PCS, 4.1, PANTRY, "🫘", 5),
  p("mill", tx("Pasta di grano antico", "Heritage wheat pasta"), tx("500 g", "500 g"), PCS, 2.6, PANTRY, "🍝", 8),
];

export type DemoCycle = {
  title: Text;
  suppliers: SupplierKey[];
  /** Days from now: orders open, orders close, pickup. */
  open: number;
  close: number;
  pickup: number;
  state: "completed" | "delivery" | "open" | "planned";
  /** Share of the usual orders: August is quiet, December is not. */
  turnout: number;
};

export const DEMO_CYCLES: DemoCycle[] = [
  { title: tx("Verdura e pane", "Veg and bread"), suppliers: ["farm", "bakery"], open: -110, close: -106, pickup: -104, state: "completed", turnout: 0.8 },
  { title: tx("Formaggi e verdura", "Cheese and veg"), suppliers: ["dairy", "farm"], open: -96, close: -92, pickup: -90, state: "completed", turnout: 1 },
  { title: tx("Miele, farina e legumi", "Honey, flour and pulses"), suppliers: ["honey", "mill"], open: -82, close: -77, pickup: -74, state: "completed", turnout: 0.7 },
  { title: tx("Verdura e pane", "Veg and bread"), suppliers: ["farm", "bakery"], open: -68, close: -64, pickup: -62, state: "completed", turnout: 0.9 },
  { title: tx("Verdura e formaggi", "Veg and cheese"), suppliers: ["farm", "dairy"], open: -54, close: -50, pickup: -48, state: "completed", turnout: 1.05 },
  { title: tx("Primi agrumi", "First citrus"), suppliers: ["citrus"], open: -42, close: -37, pickup: -34, state: "completed", turnout: 1.1 },
  { title: tx("Dispensa d'inverno", "Winter pantry"), suppliers: ["mill", "honey"], open: -33, close: -29, pickup: -27, state: "completed", turnout: 0.75 },
  { title: tx("Verdura, pane e formaggi", "Veg, bread and cheese"), suppliers: ["farm", "bakery", "dairy"], open: -21, close: -17, pickup: -15, state: "completed", turnout: 1.2 },
  // One supplier and nothing sent yet: the guided tour shows its summary.
  { title: tx("Agrumi di stagione", "Seasonal citrus"), suppliers: ["citrus"], open: -8, close: -2, pickup: 1, state: "delivery", turnout: 1.05 },
  { title: tx("Verdura, pane e formaggi", "Veg, bread and cheese"), suppliers: ["farm", "bakery", "dairy"], open: -1, close: 4, pickup: 6, state: "open", turnout: 0.6 },
  { title: tx("Miele, farina e legumi", "Honey, flour and pulses"), suppliers: ["honey", "mill"], open: 9, close: 14, pickup: 17, state: "planned", turnout: 0 },
];

export const DEMO_TEXT = {
  groupInfo: tx(
    "Siamo 25 famiglie dello stesso quartiere. Ordiniamo ogni due settimane da sei produttori della zona.\n\n**Ritiro**: il giovedì dalle 18:00 alle 19:30, nella sala della biblioteca. Porta le tue borse.\n\n**Turni**: a ogni consegna due soci preparano le cassette, a rotazione.",
    "We are 25 families from the same neighbourhood. We order every two weeks from six local producers.\n\n**Pickup**: Thursday, 6:00 to 7:30 pm, in the library hall. Bring your own bags.\n\n**Shifts**: at each delivery two members pack the crates, in turn.",
  ),
  bankHolder: tx("Esempio: non inviare denaro", "Example: do not send money"),
  topup: tx("Bonifico ricevuto", "Bank transfer received"),
  orderCharge: tx("Addebito ordine", "Order charge"),
  shipping: tx("Spedizione", "Shipping"),
  topupBody: tx("Il tuo bonifico è stato registrato: trovi il nuovo saldo nello Storico.", "Your transfer has been recorded: the new balance is in your History."),
  closedTitle: tx("Ordine chiuso", "Order closed"),
  closedBody: (title: string): Text => tx(`"${title}" è chiuso. Il ritiro è domani dalle 18:00.`, `"${title}" is closed. Pickup is tomorrow from 6 pm.`),
  openTitle: tx("Nuovo ciclo aperto", "New cycle open"),
  openBody: (title: string): Text => tx(`Puoi ordinare in "${title}".`, `You can order in "${title}".`),
};

/** The same sequence every night: the demo's figures never jump about. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export type Basket = { product: number; quantity: number }[];

/**
 * Who orders what in one cycle: `habit[i]` is member i's habit (0 to 10), the
 * result has a basket per member who orders. Cents never appear here: the
 * seed multiplies prices itself.
 */
export function demoBaskets(random: () => number, habits: readonly number[], products: readonly { appeal: number }[], turnout: number): Map<number, Basket> {
  const baskets = new Map<number, Basket>();
  habits.forEach((habit, member) => {
    // Every draw happens whether or not it is used, so one member's habit
    // does not reshuffle the others.
    const comes = random() * 10 < habit * turnout;
    const lines = 2 + Math.floor(random() * 4);
    const ranked = products
      .map((item, product) => ({ product, score: random() ** (1 / item.appeal) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, lines);
    const quantities = ranked.map(() => (random() < 0.75 ? 1 : 2));
    if (comes) baskets.set(member, ranked.map((r, i) => ({ product: r.product, quantity: quantities[i] })));
  });
  return baskets;
}
