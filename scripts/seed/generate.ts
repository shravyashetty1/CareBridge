// Writes fake seed data to scripts/seed/out/*.json
// Run with: npx tsx scripts/seed/generate.ts
// This script never reads or writes any keys.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { faker } from "@faker-js/faker";
import { generateInstitutions, generatePosts } from "./data";

faker.seed(42); // same names and numbers every run

const institutions = generateInstitutions();
const posts = generatePosts(institutions);

const outDir = join(__dirname, "out");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "institutions.json"), JSON.stringify(institutions, null, 2));
writeFileSync(join(outDir, "posts.json"), JSON.stringify(posts, null, 2));

console.log(`Wrote ${institutions.length} institutions and ${posts.length} posts to ${outDir}`);