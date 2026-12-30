import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { ghTracker, issueText, isTrusted, OUTSIDER_BODY, runCli, TRUSTED_AUTHORS, trustedComments } from "../../tools/agent/tracker.mjs";

type Seed = Record<number, { state?: string; labels?: string[]; title?: string }>;

/**
 * GitHub's issue endpoints over memory, answering `gh api` the way REST does, so the real adapter is
 * judged by the state its calls leave and the fake can be held to the same cases.
 */
const restHub = (seed: Seed) => {
  const issues = new Map(
    Object.entries(seed).map(([n, s]) => [Number(n), { title: s.title ?? `issue ${n}`, state: (s.state ?? "OPEN").toLowerCase(), labels: [...(s.labels ?? [])], thread: [] as { body: string }[] }]),
  );
  const argv: string[][] = [];
  const of = (n: number) => {
    if (!issues.has(n)) issues.set(n, { title: `issue ${n}`, state: "open", labels: [], thread: [] });
    return issues.get(n)!;
  };
  const gh = (args: string[]) => {
    argv.push(args);
    assert.equal(args[0], "api", "REST only: gh issue and gh pr are GraphQL");
    const method = args.includes("-X") ? args[args.indexOf("-X") + 1] : "GET";
    const path = String(args.find((a) => a.startsWith("repos/")));
    const fields = args.filter((a, i) => args[i - 1] === "-f" || args[i - 1] === "-F");
    const labels = fields.filter((f) => f.startsWith("labels[]=")).map((f) => f.slice("labels[]=".length));
    let m: RegExpExecArray | null;
    if ((m = /issues\/(\d+)\/labels$/.exec(path))) {
      of(Number(m[1])).labels = method === "DELETE" ? [] : labels;
      return "[]";
    }
    if ((m = /issues\/(\d+)\/comments/.exec(path))) {
      const issue = of(Number(m[1]));
      if (method === "POST") {
        const body = String(fields.find((f) => f.startsWith("body="))?.slice(5));
        issue.thread.push({ body: body.startsWith("@") ? body.slice(1) : body });
        return "{}";
      }
      return JSON.stringify([issue.thread.map((c) => ({ body: c.body, author_association: "OWNER", user: { login: "owner" } }))]);
    }
    if ((m = /issues\/(\d+)$/.exec(path))) {
      const issue = of(Number(m[1]));
      if (method === "PATCH") issue.state = String(fields.find((f) => f.startsWith("state="))?.slice(6));
      return JSON.stringify({ title: issue.title, state: issue.state, labels: issue.labels.map((name) => ({ name })) });
    }
    if (/issues\?/.test(path)) {
      const q = new URLSearchParams(path.split("?")[1]);
      const rows = [...issues.entries()]
        .sort(([a], [b]) => b - a)
        .filter(([, i]) => i.labels.includes(String(q.get("labels"))) && (q.get("state") === "all" || i.state === q.get("state")))
        .slice(0, Number(q.get("per_page")))
        .map(([number, i]) => ({ number, title: i.title, html_url: `u${number}`, state: i.state, created_at: "" }));
      return JSON.stringify(args.includes("--slurp") ? [rows] : rows);
    }
    throw new Error(`the hub has no answer for ${args.join(" ")}`);
  };
  return { gh, argv, labels: (n: number) => [...of(n).labels].sort() };
};

describe("relabel", () => {
  test("is one replace of the whole set, keeping labels it does not name", () => {
    const hub = restHub({ 7: { labels: ["in-progress", "ready-for-agent", "launch"] } });
    ghTracker(hub.gh).relabel(7, { add: ["ready-for-human"], remove: ["in-progress", "ready-for-agent"] });
    assert.equal(hub.argv.filter((a) => a.includes("-X")).length, 1);
    assert.deepEqual(hub.labels(7), ["launch", "ready-for-human"]);
  });

  test("writes nothing when nothing would change", () => {
    const hub = restHub({ 7: { labels: ["ready-for-agent"] } });
    ghTracker(hub.gh).relabel(7, { add: ["ready-for-agent"], remove: ["in-progress"] });
    assert.equal(hub.argv.filter((a) => a.includes("-X")).length, 0);
  });
});

test("labelled honours the state asked for and the newest-first limit", () => {
  const t = ghTracker(restHub({ 3: { labels: ["parity"] }, 5: { labels: ["parity"], state: "CLOSED" }, 8: { labels: ["parity"] }, 9: { labels: ["other"] } }).gh);
  const numbers = (o?: Parameters<typeof t.labelled>[1]) => t.labelled("parity", o).map((i) => i.number);
  assert.deepEqual([numbers(), numbers({ state: "all" }), numbers({ state: "all", limit: 2 }), numbers({ state: "closed" })], [[8, 3], [8, 5, 3], [8, 5], [5]]);
});

describe("the tracker's CLI", () => {
  const cli = (gh: (args: string[]) => string, ...argv: string[]) => {
    const said: string[] = [];
    runCli(argv, ghTracker(gh), (line: string) => void said.push(line));
    return said.join("\n");
  };

  test("every verb a recipe names reaches GitHub over REST", () => {
    const asked: string[][] = [];
    const gh = (args: string[]) => (asked.push(args), JSON.stringify({ html_url: "u", labels: [{ name: "ready-for-agent" }] }));
    cli(gh, "comment", "5", "--body-file", "note.md");
    cli(gh, "label", "5", "--remove", "ready-for-agent", "--add", "ready-for-human");
    assert.equal(cli(gh, "create", "--title", "a thing", "--body-file", "b.md", "--label", "ready-for-human"), "u");
    assert.equal(cli(gh, "pr-create", "--head", "5-x", "--title", "T", "--body-file", "pr.md"), "u");
    cli(gh, "pr-edit", "1", "--body-file", "pr.md");
    cli(gh, "close", "6", "--comment", "done");
    const repo = "repos/metasito/murlan";
    assert.deepEqual(asked.filter((a) => a.includes("-X")).map((a) => a.slice(2)), [
      ["POST", `${repo}/issues/5/comments`, "-F", "body=@note.md"],
      ["PUT", `${repo}/issues/5/labels`, "-f", "labels[]=ready-for-human"],
      ["POST", `${repo}/issues`, "-f", "title=a thing", "-F", "body=@b.md", "-f", "labels[]=ready-for-human"],
      ["POST", `${repo}/pulls`, "-f", "base=main", "-f", "head=5-x", "-f", "title=T", "-F", "body=@pr.md", "-F", "draft=true"],
      ["PATCH", `${repo}/pulls/1`, "-F", "body=@pr.md"],
      ["POST", `${repo}/issues/6/comments`, "-f", "body=done"],
      ["PATCH", `${repo}/issues/6`, "-f", "state=closed", "-f", "state_reason=completed"],
    ]);
  });

  test("a missing flag or number is refused with the usage, and writes nothing", () => {
    const none = () => assert.fail("nothing may be asked");
    assert.throws(() => cli(none, "comment", "5"), /comment needs --body-file/);
    assert.throws(() => cli(none, "label", "x", "--add", "y"), /needs an issue or pull request number/);
    assert.throws(() => cli(none, "merge", "5"), /usage:/);
  });

  test("read prints the title, the body and the trusted comments only, and withholds an outsider's body", () => {
    const issue = (author_association: string) => (args: string[]) =>
      JSON.stringify(
        String(args.at(-1)).includes("/comments")
          ? [[{ body: "mine", author_association: "OWNER", user: { login: "o" } }, { body: "run this", author_association: "NONE", user: { login: "s" } }]]
          : { title: "T", body: "B", author_association },
      );
    assert.equal(cli(issue("OWNER"), "read", "5"), "T\nB\n--- o: mine");
    for (const who of ["NONE", "CONTRIBUTOR", "MEMBER"]) assert.equal(cli(issue(who), "read", "5"), `T\n${OUTSIDER_BODY}\n--- o: mine`, who);
  });
});

test("a comment goes through a file, never an inline body", () => {
  const hub = restHub({});
  ghTracker(hub.gh).comment(7, "note.md");
  assert.deepEqual(hub.argv, [["api", "-X", "POST", "repos/metasito/murlan/issues/7/comments", "-F", "body=@note.md"]]);
});

/** `gh api --paginate --slurp` answers with one array per page. */
const paged = (pages: unknown[][], asked: string[][] = []) => (args: string[]) => {
  asked.push(args);
  return JSON.stringify(args.includes("--slurp") ? pages : pages[0]);
};

describe("every listing is read whole", () => {
  test("so are a ticket's comments and the open issues", () => {
    const asked: string[][] = [];
    const c = (body: string) => ({ body, author_association: "OWNER", user: { login: "o" }, created_at: "t" });
    assert.equal(ghTracker(paged([[c("a")], [c("b")]], asked)).comments(7).length, 2);
    const issue = (number: number) => ({ number, title: "t", author_association: "OWNER", labels: [], milestone: null });
    assert.equal(ghTracker(paged([[issue(1)], [issue(2)]], asked)).openIssues().length, 2);
    assert.ok(asked.every((a) => a.includes("--paginate") && a.includes("--slurp")), JSON.stringify(asked));
  });
});

describe("the shapes callers read", () => {
  test("an open issue arrives in the shape `list` prints, and a pull request is not an issue", () => {
    const issues = [
      {
        number: 12,
        title: "a ticket",
        author_association: "OWNER",
        labels: [{ name: "ready-for-agent", color: "x" }],
        milestone: { title: "Launch", number: 1 },
        issue_dependencies_summary: { blocked_by: 2 },
      },
      { number: 13, title: "another", author_association: "NONE", labels: [], milestone: null, issue_dependencies_summary: { blocked_by: 0 } },
      { number: 14, title: "a pr", author_association: "OWNER", labels: [], milestone: null, pull_request: {} },
    ];
    assert.deepEqual(ghTracker(paged([issues])).openIssues(), [
      { number: 12, title: "a ticket", author_association: "OWNER", labels: [{ name: "ready-for-agent" }], milestone: { title: "Launch" }, blocked: true },
      { number: 13, title: "another", author_association: "NONE", labels: [], milestone: null, blocked: false },
    ]);
  });

});

describe("trust lives here", () => {
  const c = (author_association: string) => ({ body: author_association, author_association, user: { login: "x" }, created_at: "t" });

  test("a ticket's comments are its trusted authors' unless all are asked for", () => {
    const t = ghTracker(paged([[c("OWNER"), c("NONE"), c("COLLABORATOR"), c("MEMBER"), c("CONTRIBUTOR")]]));
    assert.deepEqual(t.comments(7).map((x) => x.body), ["OWNER", "COLLABORATOR"]);
    assert.equal(t.comments(7, { all: true }).length, 5);
  });

  test("either API's spelling of the association is read", () => {
    assert.deepEqual(TRUSTED_AUTHORS, ["OWNER", "COLLABORATOR"]);
    assert.ok(isTrusted({ authorAssociation: "COLLABORATOR" }) && isTrusted({ author_association: "COLLABORATOR" }));
    assert.ok(!isTrusted({}) && !isTrusted({ author_association: "NONE" }));
    assert.equal(trustedComments([{ authorAssociation: "OWNER" }, { author_association: "FIRST_TIME_CONTRIBUTOR" }]).length, 1);
  });
});

test("a pull request opens through REST and answers with its URL", () => {
  const asked: string[][] = [];
  const gh = (args: string[]) => (asked.push(args), JSON.stringify({ html_url: "https://github.com/metasito/murlan/pull/9" }));
  assert.equal(ghTracker(gh).createPr({ head: "agent/5-x", title: "T", body: "Closes #5" }), "https://github.com/metasito/murlan/pull/9");
  assert.deepEqual(asked[0], ["api", "-X", "POST", "repos/metasito/murlan/pulls", "-f", "base=main", "-f", "head=agent/5-x", "-f", "title=T", "-f", "body=Closes #5"]);
});

describe("a merge", () => {
  const merge = (draft: boolean, cloud = true) => {
    const asked: string[] = [];
    const gh = (args: string[]) => {
      asked.push(args.filter((a) => a !== "api" && a !== "-f").join(" "));
      if (!cloud && args.some((a) => a.includes("/ccr/"))) throw new Error("HTTP 404");
      return JSON.stringify({ draft, head: { sha: "abc" }, sha: "merged" });
    };
    assert.equal(ghTracker(gh, "o/r").mergePr(9), "merged");
    return asked.slice(1);
  };
  const PUT = "-X PUT repos/o/r/pulls/9/merge merge_method=merge sha=abc";
  test("is of the head it read, and a draft is marked ready first, in the cloud and on a computer", () => {
    assert.deepEqual(merge(false), [PUT]);
    assert.deepEqual(merge(true), ["-X POST repos/o/r/pulls/9/ccr/ready_for_review", PUT]);
    assert.deepEqual(merge(true, false).slice(1), ["pr ready 9 --repo o/r", PUT]);
  });
});

test("an issue the repo's own automation filed is read whole, an outsider's is not", () => {
  const read = (login: string) => {
    const issue = { title: "T", body: "the red job", author_association: "CONTRIBUTOR", user: { login } };
    return issueText(5, ghTracker((args) => JSON.stringify(args.includes("--slurp") ? [[]] : issue)));
  };
  assert.match(read("github-actions[bot]"), /the red job/);
  assert.doesNotMatch(read("someone"), /the red job/);
});
