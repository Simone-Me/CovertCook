import { describe, expect, it } from "vitest";
import { seatBehindCode } from "../src/features/rounds/seatBehindCode";

const seat = {
  id: "r1",
  join_code: "ABC123",
  status: "ASSIGNED",
  approved: true,
  member_status: "ACTIVE",
} as const;

describe("seatBehindCode", () => {
  it("takes a seated chef straight to the dinner, however the code is typed", () => {
    expect(seatBehindCode([seat], " abc123 ")).toBe("/rounds/r1");
  });

  it("sends a dinner that is over home", () => {
    expect(seatBehindCode([{ ...seat, status: "ARCHIVED" }], "ABC123")).toBe(
      "/",
    );
    expect(seatBehindCode([{ ...seat, status: "CANCELLED" }], "ABC123")).toBe(
      "/",
    );
  });

  it("leaves waiting, left, removed and unknown codes to join_round", () => {
    expect(seatBehindCode([{ ...seat, approved: false }], "ABC123")).toBeNull();
    expect(
      seatBehindCode([{ ...seat, member_status: "LEFT" }], "ABC123"),
    ).toBeNull();
    expect(
      seatBehindCode([{ ...seat, member_status: "REMOVED" }], "ABC123"),
    ).toBeNull();
    expect(seatBehindCode([seat], "ZZZ999")).toBeNull();
    expect(seatBehindCode(undefined, "ABC123")).toBeNull();
  });
});
