/**
 * The JSON that `wrangler d1 execute --json` prints. With `--remote --file`, Wrangler first writes
 * its upload progress to stdout (`├ Checking if file needs uploading`, `│ 🌀 Uploading complete.`),
 * so the JSON starts at the first line that opens an array or an object. Parsing the whole output
 * would throw after the SQL had already run.
 */
export const parseWranglerJson = (output: string): unknown => {
  const start = output.search(/^[[{]/mu);
  if (start === -1) {
    throw new Error(`No JSON in Wrangler's output:\n${output}`);
  }
  return JSON.parse(output.slice(start));
};
