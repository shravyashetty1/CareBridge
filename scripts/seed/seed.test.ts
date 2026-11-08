import { describe, it, expect, beforeAll } from "vitest";
import { faker } from "@faker-js/faker";
import {
  generateInstitutions,
  generatePosts,
  CATEGORIES,
  type Institution,
  type Post,
} from "./data";

describe("seed data", () => {
  let institutions: Institution[];
  let posts: Post[];
  const now = new Date("2026-11-08T12:00:00Z");

  beforeAll(() => {
    faker.seed(42);
    institutions = generateInstitutions();
    posts = generatePosts(institutions, now);
  });

  it("makes 8 institutions: 5 orphanages and 3 old-age homes", () => {
    expect(institutions).toHaveLength(8);
    expect(institutions.filter((i) => i.type === "orphanage")).toHaveLength(5);
    expect(institutions.filter((i) => i.type === "old_age_home")).toHaveLength(3);
  });

  it("makes 30 posts covering every category", () => {
    expect(posts).toHaveLength(30);
    for (const category of CATEGORIES) {
      expect(posts.some((p) => p.category === category)).toBe(true);
    }
  });

  it("gives only food posts an expiry of 1 to 30 days", () => {
    for (const p of posts) {
      if (p.category === "food") {
        const days = (new Date(p.expires_at!).getTime() - now.getTime()) / 86_400_000;
        expect(days).toBeGreaterThanOrEqual(1);
        expect(days).toBeLessThanOrEqual(30);
      } else {
        expect(p.expires_at).toBeNull();
      }
    }
  });

  it("links every post to a real institution", () => {
    const ids = new Set(institutions.map((i) => i.id));
    for (const p of posts) expect(ids.has(p.institution_id)).toBe(true);
  });

  it("only old-age homes post mobility aids", () => {
    for (const p of posts.filter((x) => x.category === "mobility_aids")) {
      const owner = institutions.find((i) => i.id === p.institution_id)!;
      expect(owner.type).toBe("old_age_home");
    }
  });

  it("contains no keys or secrets", () => {
    const text = JSON.stringify({ institutions, posts }).toLowerCase();
    expect(text).not.toContain("service_role");
    expect(text).not.toContain("eyj"); // start of a JWT
  });
});