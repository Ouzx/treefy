import { Clock } from "../../shared/icons";
import { tip } from "../../shared/Tip";
import { go } from "../../store";
import { spent } from "./clock";
import { long } from "./words";

/** How long the change open was read in all, in the top bar, there only while one is; pressed, the timesheet. */
export function Timer() {
  if (spent.value === undefined) {
    return null;
  }
  const said = long(spent.value);
  return (
    <button
      type="button"
      class="timer roomy"
      onClick={() => go({ view: "time" })}
      aria-label={`${said} on this change: the timesheet`}
      {...tip("How long you've read this change; press for your timesheet")}
    >
      <Clock size={13} />
      {/* A new minute rises in */}
      <span key={said} class="num">
        {said}
      </span>
    </button>
  );
}
