import { describe, expect, test } from "vitest";

import { definesAt, modeSaid, patch, symbolLines, symbols } from "../src";
import { commit, cost, git, repo, t } from "./fixture";

describe("patch reads git diff output, file by file", () => {
  test("renames, binaries, added, deleted and empty files, a missing newline, a path with a space or a quote", () => {
    const dir = repo({
      "old name.ts": "a\nb\nc\nd\ne\nf\n",
      "gone.ts": "x\n",
      "logo.png": "\0PNG",
      "keep.ts": "one\ntwo",
    });
    commit(dir, {
      "old name.ts": null,
      "new name.ts": "a\nb\nc\nd\ne\nF\n",
      "gone.ts": null,
      "logo.png": "\0PNG2",
      "keep.ts": "one\ntwo\n",
      'x"y.ts': "q\n",
      "empty.ts": "",
    });
    const out = git(
      dir,
      "-c",
      "core.quotePath=false",
      "diff",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--full-index",
      "-M",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "HEAD~",
      "HEAD"
    );
    const files = new Map(patch(out).map((f) => [f.path, f]));
    expect([...files.keys()].sort()).toEqual([
      "empty.ts",
      "gone.ts",
      "keep.ts",
      "logo.png",
      "new name.ts",
      'x"y.ts',
    ]);
    expect(files.get("empty.ts")).toEqual({
      path: "empty.ts",
      status: "added",
      hunks: [],
    });
    expect(files.get("gone.ts")).toEqual({
      path: "gone.ts",
      status: "deleted",
      hunks: [
        {
          old: 1,
          oldLines: 1,
          new: 0,
          newLines: 0,
          context: "",
          lines: ["-x"],
        },
      ],
    });
    expect(files.get("keep.ts")).toEqual({
      path: "keep.ts",
      status: "modified",
      hunks: [
        {
          old: 1,
          oldLines: 2,
          new: 1,
          newLines: 2,
          context: "",
          lines: [" one", "-two", "\\ No newline at end of file", "+two"],
        },
      ],
    });
    // A binary keeps its new blob id, from the index line, so its mark follows its content
    expect(files.get("logo.png")).toEqual({
      path: "logo.png",
      status: "modified",
      binary: true,
      blob: git(dir, "rev-parse", "HEAD:logo.png").trim(),
      hunks: [],
    });
    expect(files.get("new name.ts")).toEqual({
      path: "new name.ts",
      from: "old name.ts",
      status: "renamed",
      hunks: [
        {
          old: 3,
          oldLines: 4,
          new: 3,
          newLines: 4,
          context: "b",
          lines: [" c", " d", " e", "-f", "+F"],
        },
      ],
    });
    expect(files.get('x"y.ts')).toEqual({
      path: 'x"y.ts',
      status: "added",
      hunks: [
        {
          old: 0,
          oldLines: 0,
          new: 1,
          newLines: 1,
          context: "",
          lines: ["+q"],
        },
      ],
    });
  });

  test("a file made executable, or no longer, with other changes or none", () => {
    const mode = (
      name: string,
      was: string,
      now: string,
      ...more: string[]
    ) => [
      `diff --git a/${name} b/${name}`,
      `old mode ${was}`,
      `new mode ${now}`,
      ...more,
    ];
    const out = t(
      ...mode("run.sh", "100644", "100755"),
      ...mode("old.sh", "100755", "100644"),
      ...mode(
        "both.sh",
        "100644",
        "100755",
        "index 1111111..2222222",
        "--- a/both.sh",
        "+++ b/both.sh",
        "@@ -1 +1 @@",
        "-a",
        "+b"
      ),
      ...mode(
        "new.sh",
        "100644",
        "100755",
        "similarity index 100%",
        "rename from was.sh",
        "rename to new.sh"
      ),
      ""
    );
    expect(
      patch(out).map((f) => [f.path, f.status, f.executable, f.hunks.length])
    ).toEqual([
      ["run.sh", "modified", true, 0],
      ["old.sh", "modified", false, 0],
      ["both.sh", "modified", true, 1],
      ["new.sh", "renamed", true, 0],
    ]);
  });

  test("a new file that is a program says so; a plain one doesn't", () => {
    const added = (name: string, mode: string) => [
      `diff --git a/${name} b/${name}`,
      `new file mode ${mode}`,
      "index 0000000..1111111",
      "--- /dev/null",
      `+++ b/${name}`,
      "@@ -0,0 +1 @@",
      "+a",
    ];
    const out = patch(
      t(...added("run.sh", "100755"), ...added("a.ts", "100644"), "")
    );
    expect(out.map((f) => [f.path, f.executable, modeSaid(f)])).toEqual([
      ["run.sh", true, "executable"],
      ["a.ts", undefined, undefined],
    ]);
  });

  test("a hunk's lines are counted, so a line that reads like a header is content", () => {
    const out = t(
      "diff --git a/x.md b/x.md",
      "--- a/x.md",
      "+++ b/x.md",
      "@@ -1,2 +1,2 @@ ## Intro",
      "--- a/y",
      "+++ b/y",
      " kept",
      ""
    );
    expect(patch(out)).toEqual([
      {
        path: "x.md",
        status: "modified",
        hunks: [
          {
            old: 1,
            oldLines: 2,
            new: 1,
            newLines: 2,
            context: "## Intro",
            lines: ["--- a/y", "+++ b/y", " kept"],
          },
        ],
      },
    ]);
  });
});

test("definesAt: a comparison at the start of a wrapped condition's line defines nothing", () => {
  const text = [
    "if (",
    '  name === "tea" ||',
    "  count < 3 ||",
    "  count <= 3",
    ") {",
    "}",
    "class Pot {",
    "  fill<T>(cup: T) {",
    "  }",
    "  name = 1;",
    "}",
  ].join("\n");
  expect(definesAt(text, "name", 2)).toBe(false);
  expect(definesAt(text, "count", 3)).toBe(false);
  expect(definesAt(text, "count", 4)).toBe(false);
  expect(definesAt(text, "fill", 8)).toBe(true);
  expect(definesAt(text, "name", 10)).toBe(true);
});

test("definesAt: the very line that defines a name, under its doc comment and inside a class too; never one that calls it", () => {
  const text = [
    "/**",
    " * steep: a cup's time.",
    " */",
    "export async function steep(time: number) {",
    "  await steep(time - 1);",
    "}",
    "class Pot {",
    "  fill(cups: number): void {",
    "    this.fill(cups);",
    "  }",
    "}",
    "const lid = () => steep(3);",
  ].join("\n");
  const on = (name: string) =>
    text
      .split("\n")
      .flatMap((_, i) => (definesAt(text, name, i + 1) ? [i + 1] : []));
  expect(on("steep")).toEqual([4]);
  expect(on("fill")).toEqual([8]);
  expect(on("lid")).toEqual([12]);
  expect(definesAt(text, "lid", 99)).toBe(false);
});

describe("symbolLines: where a symbol is defined, to the end of its block", () => {
  test("TypeScript: functions, consts, members and methods; a call is not a definition", () => {
    const ts = t(
      'import x from "y"',
      "",
      "export async function review(",
      "  io: Io,",
      "): Promise<R> {",
      "  return 1",
      "}",
      "",
      "export const LOOK = {",
      "  step: 1,",
      "  label: 2,",
      "}",
      "class Job {",
      "  run(a) {",
      "    go(a)",
      "  }",
      "  stop = () => 0",
      "}"
    );
    expect(symbolLines(ts, "review")).toEqual([3, 7]);
    expect(symbolLines(ts, "LOOK")).toEqual([9, 12]);
    expect(symbolLines(ts, "label")).toEqual([11, 11]);
    expect(symbolLines(ts, "Job.run")).toEqual([14, 16]);
    expect(symbolLines(ts, "stop")).toEqual([17, 17]);
    expect(symbolLines(ts, "go")).toBeUndefined();
  });

  test("a type broken over lines closes on a > at the definition's indent: its body is still its own", () => {
    const ts = t(
      "async function read(",
      "  path: string",
      "): Promise<",
      "  | { text: string }",
      "  | undefined",
      "> {",
      "  return at(path)",
      "}",
      "const TONE: Record<",
      '  Pr["state"],',
      "  string",
      "> = {",
      '  open: "green",',
      "}"
    );
    expect(symbolLines(ts, "read")).toEqual([1, 8]);
    expect(symbolLines(ts, "TONE")).toEqual([9, 14]);
  });

  test("C and C++: a class's labels and the preprocessor's lines, written at the left of a block, don't end it", () => {
    const cpp = t(
      "class Job : public Base",
      "{",
      "public:",
      "  void run() {",
      "    go();",
      "#ifdef SLOW",
      "    wait();",
      "#endif",
      "  }",
      "private:",
      "  int left(int n) {",
      "    return n;",
      "  }",
      "};"
    );
    expect(symbolLines(cpp, "Job")).toEqual([1, 14]);
    expect(symbolLines(cpp, "Job.run")).toEqual([4, 9]);
    expect(symbolLines(cpp, "Job.left")).toEqual([11, 13]);
    expect(symbols(cpp).map((d) => d.path)).toEqual([
      "Job",
      "Job.run",
      "Job.left",
    ]);
    // Past the block's own }, they are the next lines' business
    const c = t(
      "int run(void)",
      "{",
      "#if FAST",
      "  a();",
      "#endif",
      "  b();",
      "}",
      "",
      "#define TWICE(x) \\",
      "  ((x) + (x))",
      "int next(void) { return 1; }"
    );
    expect(symbolLines(c, "run")).toEqual([1, 7]);
    expect(symbolLines(c, "next")).toEqual([11, 11]);
  });

  test("a definition after its type beats a call that starts a line; generics, pointers and references before the name", () => {
    const java = t(
      "class Mailer {",
      "  void run() {",
      "    send(message,",
      "      recipients);",
      "  }",
      "",
      "  public int send(String m, List<String> r) {",
      "    return 1;",
      "  }",
      "}"
    );
    expect(symbolLines(java, "Mailer.send")).toEqual([7, 9]);
    expect(
      symbolLines(
        t(
          "class Lists {",
          "  public static <T> T first(List<T> list) {",
          "    return list.get(0);",
          "  }",
          "}"
        ),
        "Lists.first"
      )
    ).toEqual([2, 4]);
    expect(
      symbolLines(t("static char * name(int x) {", "  return 0;", "}"), "name")
    ).toEqual([1, 3]);
    expect(
      symbolLines(t("int & get(Box &b) {", "  return b.v;", "}"), "get")
    ).toEqual([1, 3]);
  });

  test("a method is found before a line that uses its name after a ? or a key's colon", () => {
    const ts = t(
      "class Config {",
      "  read(text) {",
      "    return text",
      "      ? parse(text)",
      "      : { data: parse(text), }",
      "  }",
      "  parse(text) {",
      "    return 1",
      "  }",
      "}"
    );
    expect(symbolLines(ts, "Config.parse")).toEqual([7, 9]);
  });

  test("the outermost definition wins: a local of the same name in an earlier function does not hide it", () => {
    expect(
      symbolLines(
        t(
          "function trees() {",
          "  const text = 1",
          "}",
          "function text() {",
          "  return 2",
          "}"
        ),
        "text"
      )
    ).toEqual([4, 6]);
  });

  test("Kotlin, Java, C#, C and Dart: a definition after its type; a call after return or await is not one", () => {
    expect(
      symbolLines(
        t(
          "class Job {",
          "    fun send(x: Int): Int {",
          "        return x",
          "    }",
          "}"
        ),
        "send"
      )
    ).toEqual([2, 4]);
    expect(
      symbolLines(
        t(
          "public class Job {",
          "  public int send(int x) {",
          "    return x;",
          "  }",
          "}"
        ),
        "Job.send"
      )
    ).toEqual([2, 4]);
    expect(
      symbolLines(
        t(
          "  public async Task<int> Send(int x)",
          "  {",
          "    return await Send(x);",
          "  }"
        ),
        "Send"
      )
    ).toEqual([1, 4]);
    expect(
      symbolLines(t("static int send(int x) {", "  return x;", "}"), "send")
    ).toEqual([1, 3]);
    expect(
      symbolLines(
        t("Future<void> send() async {", "  await other();", "}"),
        "send"
      )
    ).toEqual([1, 3]);
    expect(
      symbolLines(
        t("void run() {", "  return send(x);", "  await send(y);", "}"),
        "send"
      )
    ).toBeUndefined();
  });

  test("Python, Go, Rust and Markdown headings", () => {
    const py = t(
      "class Repo:",
      "    def diff(self, a):",
      "        return a",
      "",
      "    def log(self):",
      "        pass",
      "LIMIT = 3"
    );
    expect(symbolLines(py, "Repo.diff")).toEqual([2, 3]);
    expect(symbolLines(py, "LIMIT")).toEqual([7, 7]);
    expect(
      symbolLines(
        t("func (r *Repo) Diff(a int) int {", "\treturn a", "}"),
        "Diff"
      )
    ).toEqual([1, 3]);
    expect(
      symbolLines(t("pub(crate) fn diff() {", "    1", "}"), "diff")
    ).toEqual([1, 3]);
    expect(symbolLines(t("# Tool", "## Install", "run it"), "Install")).toEqual(
      [2, 2]
    );
  });

  test("outside its type's block, a member is one whose receiver or qualifier names the type: never another type's of its name", () => {
    const go = t(
      "type Job struct {",
      "\tID int",
      "}",
      "",
      "type Worker struct {",
      "\tName string",
      "}",
      "",
      "func (j *Job) String() string {",
      '\treturn "job"',
      "}",
      "",
      "func (w *Worker) String() string {",
      "\treturn w.Name",
      "}",
      "",
      "func (j Job) Run() {",
      "}"
    );
    expect(symbolLines(go, "Job.String")).toEqual([9, 11]);
    expect(symbolLines(go, "Worker.String")).toEqual([13, 15]);
    expect(symbolLines(go, "Job.Run")).toEqual([17, 18]);
    expect(symbolLines(go, "Worker.Run")).toBeUndefined();
    const ts = t(
      "class Upload {",
      "  start() {",
      "    go()",
      "  }",
      "}",
      "class Download {",
      "  stop() {}",
      "}",
      "function Job() {}",
      "Job.prototype.run = function () {",
      "  return 1",
      "}"
    );
    expect(symbolLines(ts, "Download.start")).toBeUndefined();
    expect(symbolLines(ts, "Upload.stop")).toBeUndefined();
    expect(symbolLines(ts, "Job.run")).toEqual([10, 12]);
    const rust = t(
      "struct Job {",
      "    id: u32,",
      "}",
      "",
      "struct Worker;",
      "",
      "impl Job {",
      "    fn run(&self) {",
      "    }",
      "}",
      "",
      "impl fmt::Display for Worker {",
      "    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {",
      "        Ok(())",
      "    }",
      "}"
    );
    expect(symbolLines(rust, "Job.run")).toEqual([8, 9]);
    expect(symbolLines(rust, "Worker.fmt")).toEqual([13, 15]);
    expect(symbolLines(rust, "Job.fmt")).toBeUndefined();
    expect(symbolLines(rust, "Worker.run")).toBeUndefined();
    const cpp = t(
      "struct Job {",
      "  int id;",
      "};",
      "",
      "void Job::start() {",
      "  Worker::stop();",
      "}"
    );
    expect(symbolLines(cpp, "Job.start")).toEqual([5, 7]);
    expect(symbolLines(cpp, "Job.stop")).toBeUndefined();
  });

  test("a line of Rust's impl with a long run of spaces costs what any line does, and its type is found through spaces all the same", async () => {
    const long = t("struct Job;", `impl${" ".repeat(3000)}x`);
    expect(symbolLines(long, "Job.run")).toBeUndefined();
    expect(await cost(() => symbolLines(long, "Job.run"))).toBeLessThan(1000);
    // Nor on one line of a long run of spaces
    const wide = " ".repeat(200_000);
    for (const line of [`use${wide}x`, `x()${wide}!`, `# x${wide}!`]) {
      expect(await cost(() => symbolLines(line, "x"))).toBeLessThan(200);
    }
    expect(
      symbolLines(
        t(
          "struct Job;",
          "impl  Task\tfor   Job  {",
          "    fn run(&self) {",
          "    }",
          "}"
        ),
        "Job.run"
      )
    ).toEqual([3, 4]);
  });

  test("JavaScript's void before a call is no type: a bare void line defines its name only with typed parameters or a block", () => {
    expect(
      symbolLines(
        t(
          "function load() {",
          "  void readFile(path, at).then((t) => t)",
          "  void open(n)",
          "  void add()",
          "}"
        ),
        "readFile"
      )
    ).toBeUndefined();
    expect(symbolLines("  void open(n);", "open")).toBeUndefined();
    expect(symbolLines("  void add()", "add")).toBeUndefined();
    expect(
      symbolLines(
        t("class Job {", "  void run() {", "    go();", "  }", "}"),
        "Job.run"
      )
    ).toEqual([2, 4]);
    expect(
      symbolLines(
        t("interface Mailer {", "  void Send(string m);", "}"),
        "Mailer.Send"
      )
    ).toEqual([2, 2]);
    expect(
      symbolLines(
        t("public class Job", "{", "  public void Run()", "  {", "  }", "}"),
        "Run"
      )
    ).toEqual([3, 5]);
  });

  test("a call over several lines, or handed a callback, is no definition: once its parentheses close, no body or type follows", () => {
    const mail = t(
      "export function deliver(to: string) {",
      "  send(",
      "    to,",
      "    body",
      "  );",
      "  send(to, () => {",
      "    done()",
      "  });",
      "}"
    );
    expect(symbolLines(mail, "send")).toBeUndefined();
    expect(
      symbolLines(
        t(
          "class Job {",
          "  send(",
          "    to: string,",
          "  ): void {",
          "    go(to)",
          "  }",
          "}"
        ),
        "Job.send"
      )
    ).toEqual([2, 6]);
    expect(
      symbolLines(
        t("interface Mailer {", "  send(to: string): void;", "}"),
        "Mailer.send"
      )
    ).toEqual([2, 2]);
    const run = t("func run() {", "\tgo worker(ch)", "\tdefer close(ch)", "}");
    expect(symbolLines(run, "worker")).toBeUndefined();
    expect(symbolLines(run, "close")).toBeUndefined();
  });

  test("the comments, decorators and attributes right above a definition are part of it; a blank line parts them", () => {
    const ts = t(
      'import x from "y"',
      "",
      "/**",
      " * Sends a batch.",
      " */",
      "@traced()",
      "export function send(batch) {",
      "  return 1",
      "}",
      "",
      "// not this one",
      "",
      "function pick() {}"
    );
    expect(symbolLines(ts, "send")).toEqual([3, 9]);
    expect(symbolLines(ts, "pick")).toEqual([13, 13]);
    expect(
      symbolLines(
        t(
          "class Repo:",
          "    x = 1",
          "    # the diff",
          "    @cached",
          "    def diff(self):",
          "        return 1"
        ),
        "Repo.diff"
      )
    ).toEqual([3, 6]);
    expect(
      symbolLines(
        t(
          "#[derive(Debug)]",
          "/// A job.",
          "pub struct Job {",
          "    id: u32,",
          "}"
        ),
        "Job"
      )
    ).toEqual([1, 5]);
  });

  test("a call in a list, a comma after it, is no definition either", () => {
    expect(
      symbolLines(
        t(
          "const [a, b] = await Promise.all([",
          "  catalog(io, root),",
          "  log(io),",
          "])"
        ),
        "catalog"
      )
    ).toBeUndefined();
    expect(
      symbolLines(t("const LOOK = {", "  run: () => go(x),", "}"), "run")
    ).toEqual([2, 2]);
  });

  test("a signature with no body, a TypeScript overload or a C prototype, gives way to a later one with a body", () => {
    expect(
      symbolLines(
        t(
          "export function send(batch: string[]): number;",
          "export function send(",
          "  batch: string",
          "): number;",
          "export function send(batch: string[] | string) {",
          "  return batch.length",
          "}"
        ),
        "send"
      )
    ).toEqual([5, 7]);
    expect(
      symbolLines(
        t("int send(int n);", "", "int send(int n) {", "  return n;", "}"),
        "send"
      )
    ).toEqual([3, 5]);
    expect(
      symbolLines(
        t(
          "class Job {",
          "  run(n: number): void;",
          "  run(n: any) {",
          "    go(n)",
          "  }",
          "}"
        ),
        "Job.run"
      )
    ).toEqual([3, 5]);
    // With no body anywhere, the signature is the definition
    expect(
      symbolLines(
        t("interface Job {", "  run(n: number): void;", "}"),
        "Job.run"
      )
    ).toEqual([2, 2]);
  });
});

describe("symbols: every definition a file holds, as an outline lists them", () => {
  const short = (text: string) =>
    symbols(text).map((s) => `${s.path}:${s.line}-${s.end}:${s.kind}`);

  test("TypeScript: the top level's definitions, a class's members by their path; a function's locals and calls are not the file's", () => {
    const ts = t(
      'import x from "y"',
      "",
      "export async function review(",
      "  io: Io,",
      "): Promise<R> {",
      "  const local = 1",
      "  return go(local)",
      "}",
      "",
      "export const LOOK = {",
      "  step: 1,",
      "}",
      "class Job {",
      "  name: string",
      "  run(a) {",
      "    go(a)",
      "  }",
      "  stop = () => 0",
      "  static get size() {",
      "    return 1",
      "  }",
      "}",
      "void main()",
      "export default function* walk() {}",
      "interface Shape {",
      "  area(): number",
      "}",
      "type Id = string"
    );
    expect(short(ts)).toEqual([
      "review:3-8:function",
      "LOOK:10-12:const",
      "Job:13-22:class",
      "Job.name:14-14:field",
      "Job.run:15-17:method",
      "Job.stop:18-18:field",
      "Job.size:19-21:method",
      "walk:24-24:function",
      "Shape:25-27:interface",
      "Shape.area:26-26:method",
      "Id:28-28:type",
    ]);
    // Each one's path finds it again
    for (const s of symbols(ts)) {
      expect([s.path, symbolLines(ts, s.path)]).toEqual([
        s.path,
        [s.line, s.end],
      ]);
    }
  });

  test("Python, Java, Go and Rust: methods inside classes and impls, a definition after its type, assignments at the top", () => {
    expect(
      short(
        t(
          "class Repo:",
          "    def diff(self, a):",
          "        return a",
          "",
          "    def log(self):",
          "        pass",
          "LIMIT = 3",
          "if LIMIT == 3:",
          "    pass"
        )
      )
    ).toEqual([
      "Repo:1-6:class",
      "Repo.diff:2-3:def",
      "Repo.log:5-6:def",
      "LIMIT:7-7:field",
    ]);
    expect(
      short(
        t(
          "public class Mailer {",
          "  void run() {",
          "    send(message,",
          "      recipients);",
          "  }",
          "",
          "  public int send(String m) {",
          "    return 1;",
          "  }",
          "}"
        )
      )
    ).toEqual([
      "Mailer:1-10:class",
      "Mailer.run:2-5:method",
      "Mailer.send:7-9:method",
    ]);
    expect(
      short(
        t(
          "func (r *Repo) Diff(a int) int {",
          "\treturn a",
          "}",
          "type Repo struct {",
          "\tname string",
          "}"
        )
      )
    ).toEqual(["Diff:1-3:func", "Repo:4-6:type"]);
    expect(
      short(
        t(
          "impl Repo {",
          "    pub fn diff(&self) -> i32 {",
          "        1",
          "    }",
          "}"
        )
      )
    ).toEqual(["Repo:1-5:impl", "Repo.diff:2-4:fn"]);
  });
});
