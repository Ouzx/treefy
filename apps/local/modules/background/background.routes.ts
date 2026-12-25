import { chmodSync, existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { imageType } from "../../app/types";
import { fail, imageIn, imageSent } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { imageAt, imageFolder, saveImage } from "../../shared/notes";
import { yours } from "../../shared/yours";

/** The picture you put behind the app, in treefy's data folder as a note's image is kept in a store: one, for every project. */
const at = () => yours("picture");
const names = () =>
  existsSync(imageFolder(at())) ? readdirSync(imageFolder(at())) : [];

/** Your picture behind the app (ADR-161): given, kept in place of the one before, or taken away. */
export async function backgroundRoutes({
  req,
  url,
}: Ask): Promise<Response | undefined> {
  if (url.pathname !== "/api/picture") {
    return undefined;
  }
  switch (req.method) {
    case "GET": {
      const [name] = names();
      const bytes = name && imageAt(at(), name);
      return bytes
        ? imageSent(bytes, imageType(name)!)
        : new Response(null, { status: 204 });
    }
    case "PUT": {
      const bytes = await imageIn(req);
      if (bytes instanceof Response) {
        return bytes;
      }
      const before = names();
      const kept = saveImage(at(), bytes);
      if (!kept) {
        return fail(415, "not a PNG, JPEG, GIF or WebP image");
      }
      chmodSync(join(imageFolder(at()), kept), 0o600);
      for (const name of before) {
        rmSync(join(imageFolder(at()), name), { force: true });
      }
      return new Response(null, { status: 204 });
    }
    case "DELETE": {
      rmSync(at(), { recursive: true, force: true });
      return new Response(null, { status: 204 });
    }
  }
  return undefined;
}
