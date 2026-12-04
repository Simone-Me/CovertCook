// Types only: hooks.ts brings the Supabase client with it.
import type { MyRoundRow } from "./hooks";

/**
 * Where a code takes somebody who already has a seat behind it, or null if
 * it does not lead to one of theirs. The same link is what people keep in
 * the group chat and tap again later; answering "you can't use this code"
 * to someone who is sitting at that very table read as a failure (and once
 * the dinner had started, join_round said it was closed to new chefs).
 * A dinner that is over (archived, cancelled) is not a way in: home instead.
 * Waiting for approval, or a seat you left, is not a seat: join_round still
 * answers those, with its own words.
 */
export function seatBehindCode(
  rounds:
    | Pick<
        MyRoundRow,
        "id" | "join_code" | "status" | "approved" | "member_status"
      >[]
    | undefined,
  code: string,
): string | null {
  const wanted = code.trim().toUpperCase();
  if (!wanted || !rounds) return null;
  const mine = rounds.find((r) => r.join_code?.toUpperCase() === wanted);
  if (!mine || mine.member_status !== "ACTIVE" || !mine.approved) return null;
  const over = mine.status === "CANCELLED" || mine.status === "ARCHIVED";
  return over ? "/" : `/rounds/${mine.id}`;
}
