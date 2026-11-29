import { describe, it, expect } from "vitest";
import { assertSafeSupabaseUrl } from "./guard";

describe("assertSafeSupabaseUrl", () => {
  it("allows local URLs", () => {
    expect(() => assertSafeSupabaseUrl("http://127.0.0.1:54321")).not.toThrow();
    expect(() => assertSafeSupabaseUrl("http://localhost:54321")).not.toThrow();
  });

  it("refuses a cloud URL", () => {
    expect(() => assertSafeSupabaseUrl("https://abcd.supabase.co")).toThrow(/Refusing/);
  });

  it("allows a cloud URL only with the dev-cloud flag", () => {
    expect(() => assertSafeSupabaseUrl("https://abcd.supabase.co", true)).not.toThrow();
  });

  it("refuses look-alike hosts", () => {
    expect(() => assertSafeSupabaseUrl("http://127.0.0.1.evil.com")).toThrow(/Refusing/);
    expect(() => assertSafeSupabaseUrl("http://localhost@evil.com")).toThrow(/Refusing/);
    expect(() => assertSafeSupabaseUrl("https://localhost.evil.com")).toThrow(/Refusing/);
  });

  it("refuses a missing or invalid URL", () => {
    expect(() => assertSafeSupabaseUrl(undefined)).toThrow(/missing/);
    expect(() => assertSafeSupabaseUrl("not a url")).toThrow(/not a valid URL/);
  });
});