import { describe, expect, it } from "vitest";
import { priceFor } from "@/components/packages/booking-panel";
import type { TravelPackage } from "@/lib/api";

const rishikesh = {
  price: 3999,
  starting_points: [
    { label: "From Delhi", from_city: "Delhi", price: 5499, includes: "", pickup: "Akshardham", drop: "Akshardham" },
    { label: "Join at Rishikesh", from_city: "Rishikesh", price: 3999, includes: "", pickup: "Bus stand", drop: "Bus stand" },
  ],
  features: [
    { name: "Rafting", detail: "", price: 1000, included: true, removable: true },
    { name: "Bungee", detail: "", price: 3700, included: false, removable: true },
  ],
  group_discounts: [
    { min_people: 4, percent: 8 },
    { min_people: 8, percent: 12 },
  ],
} as unknown as TravelPackage;

describe("package price", () => {
  it("uses the chosen start, drops removed features and adds extras", () => {
    expect(priceFor(rishikesh, "From Delhi", ["Rafting"], ["Bungee"], 1)).toEqual({ perPerson: 8199, percent: 0, total: 8199 });
  });

  it("applies the best group discount, same as the server's quote", () => {
    expect(priceFor(rishikesh, "From Delhi", ["Rafting"], ["Bungee"], 4).total).toBe(Math.round(8199 * 4 * 0.92));
    expect(priceFor(rishikesh, "Join at Rishikesh", [], [], 9).percent).toBe(12);
  });
});
