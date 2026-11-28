// Pure functions that build fake CareBridge seed data.
// No keys, no network, no database. Safe to import in tests.
import { faker } from "@faker-js/faker";
 
export type InstitutionType = "orphanage" | "old_age_home";
export type PostKind = "need" | "surplus";
export type Urgency = "low" | "medium" | "urgent";
export type Category =
  | "food"
  | "clothes"
  | "toys_books"
  | "medical_supplies"
  | "hygiene"
  | "mobility_aids";
 
export interface Institution {
  id: string;
  name: string;
  type: InstitutionType;
  address: string;
  lat: number;
  lng: number;
  contact_name: string;
  contact_phone: string;
  status: "verified_docs";
}
 
export interface Post {
  id: string;
  institution_id: string;
  kind: PostKind;
  category: Category;
  item_name: string;
  quantity: number;
  unit: string;
  urgency: Urgency;
  expires_at: string | null; // only food posts have an expiry
  created_at: string;
}
 
export const CATEGORIES: Category[] = [
  "food",
  "clothes",
  "toys_books",
  "medical_supplies",
  "hygiene",
  "mobility_aids",
];
 
const BOTH: InstitutionType[] = ["orphanage", "old_age_home"];
const ORPHANAGE_ONLY: InstitutionType[] = ["orphanage"];
const ELDERS_ONLY: InstitutionType[] = ["old_age_home"];
 
// "for" says which kind of home would realistically post this item.
interface ItemSpec {
  name: string;
  unit: string;
  for: InstitutionType[];
}
 
const ITEMS: Record<Category, ItemSpec[]> = {
  food: [
    { name: "Rice", unit: "kg", for: BOTH },
    { name: "Wheat flour", unit: "kg", for: BOTH },
    { name: "Packed biscuits", unit: "packs", for: BOTH },
    { name: "Cooked meals", unit: "meals", for: BOTH },
    { name: "Milk packets", unit: "litres", for: BOTH },
  ],
  clothes: [
    { name: "Winter blankets", unit: "pieces", for: BOTH },
    { name: "Cotton bedsheets", unit: "pieces", for: BOTH },
    { name: "School uniforms", unit: "sets", for: ORPHANAGE_ONLY },
    { name: "Cotton kurtas", unit: "pieces", for: ELDERS_ONLY },
  ],
  toys_books: [
    { name: "Storybooks", unit: "books", for: BOTH },
    { name: "Board games", unit: "pieces", for: BOTH },
    { name: "Colouring kits", unit: "kits", for: ORPHANAGE_ONLY },
    { name: "Notebooks", unit: "pieces", for: ORPHANAGE_ONLY },
  ],
  medical_supplies: [
    { name: "First aid kits", unit: "kits", for: BOTH },
    { name: "Face masks", unit: "boxes", for: BOTH },
    { name: "Bandage rolls", unit: "rolls", for: BOTH },
    { name: "Thermometers", unit: "pieces", for: BOTH },
  ],
  hygiene: [
    { name: "Soap bars", unit: "packs", for: BOTH },
    { name: "Toothpaste", unit: "tubes", for: BOTH },
    { name: "Sanitary pads", unit: "packs", for: BOTH },
    { name: "Adult diapers", unit: "packs", for: ELDERS_ONLY },
  ],
  mobility_aids: [
    { name: "Walking sticks", unit: "pieces", for: ELDERS_ONLY },
    { name: "Walkers", unit: "pieces", for: ELDERS_ONLY },
    { name: "Wheelchairs", unit: "pieces", for: ELDERS_ONLY },
  ],
};
 
const ORPHANAGE_NAMES = [
  "Demo Hope Children's Home",
  "Demo Sunrise Children's Home",
  "Demo Little Steps Home",
  "Demo Bright Future Home",
  "Demo Kindness Children's Home",
];
 
const OLD_AGE_HOME_NAMES = [
  "Demo Evergreen Elders Home",
  "Demo Peaceful Years Home",
  "Demo Golden Age Home",
];
 
// Centre of Bengaluru. Institutions are scattered within roughly 15 km.
const CENTRE = { lat: 12.9716, lng: 77.5946 };
 
function round(n: number, places = 5): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}
 
export function generateInstitutions(): Institution[] {
  const specs: { type: InstitutionType; name: string }[] = [
    ...ORPHANAGE_NAMES.map((name) => ({ type: "orphanage" as const, name })),
    ...OLD_AGE_HOME_NAMES.map((name) => ({
      type: "old_age_home" as const,
      name,
    })),
  ];
 
  return specs.map((spec, i) => ({
    id: faker.string.uuid(),
    name: spec.name,
    type: spec.type,
    address: `${i + 10} Demo Street, Sample Layout, Bengaluru 5600${String(
      i + 10
    ).padStart(2, "0")}`,
    lat: round(CENTRE.lat + faker.number.float({ min: -0.12, max: 0.12 })),
    lng: round(CENTRE.lng + faker.number.float({ min: -0.12, max: 0.12 })),
    contact_name: `Demo Caretaker ${i + 1}`,
    contact_phone: `+91 00000 0${String(i + 1).padStart(4, "0")}`,
    status: "verified_docs",
  }));
}
 
export function generatePosts(institutions: Institution[], now = new Date()): Post[] {
  const urgencies: Urgency[] = ["low", "medium", "urgent"];
  const posts: Post[] = [];
 
  for (let i = 0; i < 30; i++) {
    // Cycle through categories so every category appears at least 5 times.
    const category = CATEGORIES[i % CATEGORIES.length];
    // Only pick homes that could realistically post something in this category,
    // then only pick items that suit that home's type.
    const candidates = institutions.filter((inst) =>
      ITEMS[category].some((it) => it.for.includes(inst.type))
    );
    const institution = faker.helpers.arrayElement(candidates);
    const item = faker.helpers.arrayElement(
      ITEMS[category].filter((it) => it.for.includes(institution.type))
    );
 
    let expires_at: string | null = null;
    if (category === "food") {
      const days = faker.number.int({ min: 1, max: 30 });
      expires_at = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
    }
 
    posts.push({
      id: faker.string.uuid(),
      institution_id: institution.id,
      kind: faker.helpers.arrayElement<PostKind>(["need", "surplus"]),
      category,
      item_name: item.name,
      quantity: faker.number.int({ min: 2, max: 50 }),
      unit: item.unit,
      urgency: faker.helpers.arrayElement(urgencies),
      expires_at,
      created_at: now.toISOString(),
    });
  }
 
  return posts;
}
 