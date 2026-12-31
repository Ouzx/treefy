import { X } from "../../shared/icons";
import { look } from "../../shared/Lightbox";
import { name, src } from "../../store";

/** A note's images, small, a press on one showing it large; as it's written each with its way out (`onDrop`), and a place for each still on its way. */
export function Images({
  list,
  coming = 0,
  onDrop,
}: {
  list: readonly string[];
  coming?: number;
  onDrop?: (image: string) => void;
}) {
  return list.length + coming ? (
    <div class="nimgs">
      {list.map((x, i) => (
        <span class="nimg" key={x}>
          <button
            type="button"
            class="nimg-open"
            onClick={(e) =>
              look(
                list.map((path) => ({
                  path,
                  name: "Pasted image",
                  sides: [{ src: src.value.noteImage!(name.value, path) }],
                })),
                i,
                e.currentTarget.querySelector("img")!
              )
            }
            aria-label={`Show image ${i + 1} large`}
          >
            <img
              src={src.value.noteImage?.(name.value, x)}
              alt={`Pasted, ${i + 1}`}
            />
          </button>
          {onDrop && (
            <button
              type="button"
              class="nimg-x"
              onClick={() => onDrop(x)}
              aria-label={`Take image ${i + 1} out`}
              title="Take it out"
            >
              <X size={11} />
            </button>
          )}
        </span>
      ))}
      {Array.from({ length: coming }, (_, i) => (
        <span class="nimg coming" key={`coming-${i}`} aria-hidden="true" />
      ))}
    </div>
  ) : null;
}

/** The files a paste brings, taken from it. */
export function pasted(e: ClipboardEvent): File[] {
  const c = e.clipboardData;
  const files = [...(c?.files ?? [])];
  // A spreadsheet's cells come as words, a table and a picture of it: the words are what was meant
  const cells = ["text/plain", "text/html"].every((t) => c?.types.includes(t));
  if (!files.length || cells) {
    return [];
  }
  e.preventDefault();
  return files;
}

/** Keeps a file as an image of the project's notes: its name in the store; refused, it throws, in words. */
export async function keepImage(at: string, f: File) {
  const { addImage } = src.value;
  if (!addImage) {
    throw new Error(
      "This page is a snapshot, with no server to keep an image: add it in treefy app"
    );
  }
  try {
    return await addImage(at, f);
  } catch (e) {
    throw new Error(
      `The image wasn't added: ${e instanceof Error ? e.message : String(e)}`,
      { cause: e }
    );
  }
}
