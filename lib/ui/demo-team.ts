// Team chat in the open Playground (11 Dec 2026): a fictional team, with pictures and roles, so a visitor sees what the
// team conversation looks like. Nothing here reaches the relay: the Playground refuses every relay command
// (lib/vault/demo.ts), and what a visitor writes stays in the tab until it is closed. Names and words are sample data.
import { TEAM_PACK, type TaskState, type Thread } from "../sharing/threads";
import type { RoleId } from "../roles/access";

export type TeamMember = { userId: string; name: string; role: RoleId | string | null };
export type TeamSample = { people: TeamMember[]; threads: Thread[]; profiles: Record<string, string | null> };

/** A drawn portrait (head and shoulders) as an SVG data URL, standing in for a teammate's uploaded photo. */
function portrait(bg: string, skin: string, hair: string, shirt: string, long = false) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="${bg}"/>`
    + (long ? `<path d="M24 46c0-20 10-32 24-32s24 12 24 32v30H24z" fill="${hair}"/>` : "")
    + `<path d="M14 96c2-20 16-30 34-30s32 10 34 30z" fill="${shirt}"/><rect x="41" y="54" width="14" height="14" rx="5" fill="${skin}"/>`
    + `<ellipse cx="48" cy="42" rx="17" ry="19" fill="${skin}"/>`
    + `<path d="M30 40c0-14 8-22 18-22s18 8 18 22c-4-8-10-11-18-11s-14 3-18 11z" fill="${hair}"/></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

const PEOPLE = {
  priya: "5f0c1d2e-0000-4000-8000-000000000001",
  marcus: "5f0c1d2e-0000-4000-8000-000000000002",
  dana: "5f0c1d2e-0000-4000-8000-000000000003",
  sam: "5f0c1d2e-0000-4000-8000-000000000004",
};

/** The sample team, dated around `now` so the day headings read Yesterday and Today. `me` is the visitor, shown as `myName`. */
export function demoTeam(me: string, myName: string, now = new Date()): TeamSample {
  const at = (daysAgo: number, hour: number, minute: number) => { const d = new Date(now); d.setDate(d.getDate() - daysAgo); d.setHours(hour, minute, 0, 0); return d.toISOString(); };
  const day = (daysAhead: number) => { const d = new Date(now); d.setDate(d.getDate() + daysAhead); return d.toISOString().slice(0, 10); };
  let seq = 0;
  const thread = (id: string, author: string, when: string, text: string, mentions: string[], replies: [string, string, string, string[]][], task: TaskState | null): Thread => {
    const messages = [{ id: id + "-0", author, text, at: when, mentions, sequence: String(++seq) }, ...replies.map(([who, w, words, m], i) => ({ id: `${id}-${i + 1}`, author: who, text: words, at: w, mentions: m, sequence: String(++seq) }))];
    const last = messages.at(-1)!;
    return { id, pack: TEAM_PACK, target: { type: "team", ref: ["team"], label: text.slice(0, 80) }, author, createdAt: when, updatedAt: last.at, sequence: last.sequence, resolved: false, task,
      messages, events: messages.map((m, i) => ({ id: m.id, author: m.author, at: m.at, sequence: m.sequence, kind: i === 0 ? "open" as const : "reply" as const })) };
  };
  const threads = [
    thread("5f0c1d2e-0000-4000-9000-000000000001", PEOPLE.priya, at(1, 9, 12), "Morning all. The Q1 book price update is loaded. Please spot-check your top 20 items before Friday.", [], [
      [PEOPLE.marcus, at(1, 9, 30), "Will do. @Dana Ortiz can you take the fastener lines?", [PEOPLE.dana]],
      [PEOPLE.dana, at(1, 9, 41), "On it. I'll flag anything that looks off.", []],
    ], null),
    thread("5f0c1d2e-0000-4000-9000-000000000002", PEOPLE.sam, at(1, 14, 40), "Reminder: November supplier rebate claims close on the 15th. The Apex claim needs a second look before I send it.", [me], [],
      { assignee: me, due: day(3), done: false }),
    thread("5f0c1d2e-0000-4000-9000-000000000003", PEOPLE.marcus, at(0, 10, 5), "Northwind asked for a quote on 500 units of the hex bolts. Happy to hold list price, but they mentioned a competitor at 4% below.", [], [
      [PEOPLE.priya, at(0, 10, 18), "Our floor allows up to 3% on that line. Let's offer 2% with the faster delivery.", []],
    ], { assignee: PEOPLE.marcus, due: day(1), done: false }),
    thread("5f0c1d2e-0000-4000-9000-000000000004", PEOPLE.dana, at(0, 11, 22), "Brightline signed the renewal this morning. Thanks everyone for the quick turnaround on the quote.", [], [], null),
  ];
  return {
    people: [
      { userId: me, name: myName, role: "owner" },
      { userId: PEOPLE.priya, name: "Priya Shah", role: "pricing_manager" },
      { userId: PEOPLE.marcus, name: "Marcus Lee", role: "sales_manager" },
      { userId: PEOPLE.dana, name: "Dana Ortiz", role: "sales_rep" },
      { userId: PEOPLE.sam, name: "Sam Patel", role: "accountant" },
    ],
    threads,
    profiles: {
      [PEOPLE.priya]: portrait("#e7d6c4", "#b97f5a", "#2b1d16", "#7a4a7e", true),
      [PEOPLE.marcus]: portrait("#cfdbe6", "#e2b896", "#3a2a1e", "#2f5f8f"),
      [PEOPLE.dana]: portrait("#dbe7d8", "#8d5a3b", "#1c1410", "#9c5a33", true),
      [PEOPLE.sam]: portrait("#ece4cf", "#f0c9a6", "#7a5230", "#336b3f"),
    },
  };
}
