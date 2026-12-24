import { PrRefs } from "../../shared/PrMark";
import { isWorkspace } from "../../shared/prs";
import type { Pr } from "../../types";
import { CheckDot } from "./Prs";

/** A PR small, in a list or beside others: its number, how its merging stands and its repo's name before it in a workspace, its checks' dot while it's open; `state`, its state said where that's another than open. */
export const PrRef = ({ p, state }: { p: Pr; state: boolean }) => (
  <>
    <PrRefs prs={[p]} named={isWorkspace()} size={13} />
    {(p.state === "open" || p.state === "draft") && <CheckDot c={p.checks} />}
    {state && p.state !== "open" && <i>{p.state}</i>}
  </>
);
