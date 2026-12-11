"use client";
// Inbox (8 Dec 2026, blueprint section 22, item 43): one section for working with the team instead of a card on Home.
// - For you: mentions, replies and tasks for this person (ThreadsInbox), with open tasks and the activity feed.
// - Team: a conversation about no record, where typing @ picks a teammate to mention. It is sealed under the workspace
//   key every member's device holds (lib/sharing/threads.ts, TEAM_PACK), so Sales Reps read it too: never post cost there.
// - Sharing: the device keys, approvals and shared references (RelayPanel), moved off Home.
// Notifications are the unread count on the sidebar link and a card on Home; both refresh when the worker reports a relay
// change (the doorbell, the minute poll or a send), and only while the app is open.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import { PHOTO_MAX, type TaskState, type Thread } from "@/lib/sharing/threads";
import { ROLE_LABEL, isRole } from "@/lib/roles/access";
import { demoTeam } from "@/lib/ui/demo-team";
import { fmt, msg, say, t, type MessageKey } from "@/lib/i18n";
import { Badge, Button, ButtonLink, Card, FilePick, Notice } from "@/components/ui/ui";
import { Icon } from "@/components/ui/Icon";
import { REFRESH, aboutText, initial, threadsChanged } from "./Threads";
import styles from "./vault.module.css";

type Person = { userId: string; name: string; role?: string | null };
const errorText = (e: unknown) => e instanceof Error && e.message ? e.message : msg("relay.sharingCouldNotFinish");
const KIND: Record<string, MessageKey> = { mention: "thread.kind.mention", reply: "thread.kind.reply", task: "thread.kind.task" };

/** The number of unread inbox items, for the sidebar badge. Zero until this device has joined sharing. */
export function useInboxUnread(client: VaultClient | null, on: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!client || !on) { setCount(0); return; }
    let active = true;
    const load = () => void client.call("inboxState", {}).then(i => { if (active) setCount(i.joined ? Number(i.unread) : 0); }).catch(() => { if (active) setCount(0); });
    load(); window.addEventListener(REFRESH, load);
    return () => { active = false; window.removeEventListener(REFRESH, load); };
  }, [client, on]);
  return count;
}

/** "Check for new messages": one sync now, instead of waiting for the minute poll. */
export function InboxSyncButton({ client }: { client: VaultClient }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <>
    <Button size="sm" variant="ghost" icon="download" data-testid="inbox-sync" disabled={busy} loading={busy}
      onClick={() => { setBusy(true); setError(""); void client.call("relaySync", {}).then(() => threadsChanged()).catch(e => setError(errorText(e))).finally(() => setBusy(false)); }}>{t("inbox.checkNow")}</Button>
    {error && <Notice tone="bad" role="alert">{say(error)}</Notice>}
  </>;
}

/** Home: what is new in the inbox, until it has been read. Nothing shows when there is nothing new. */
export function InboxHomeCard({ client }: { client: VaultClient }) {
  const [inbox, setInbox] = useState<Results["inboxState"] | null>(null);
  useEffect(() => {
    let active = true;
    const load = () => void client.call("inboxState", {}).then(i => { if (active) setInbox(i); }).catch(() => { if (active) setInbox(null); });
    load(); window.addEventListener(REFRESH, load);
    return () => { active = false; window.removeEventListener(REFRESH, load); };
  }, [client]);
  if (!inbox?.joined || inbox.unread === "0") return null;
  const name = (id: string) => inbox.people.find(p => p.userId === id)?.name ?? id;
  const fresh = inbox.items.filter(i => BigInt(i.sequence) > BigInt(inbox.seen)).slice(0, 3);
  return <Card data-testid="home-inbox" headingId="home-inbox-heading" title={t("inbox.homeTitle", { count: Number(inbox.unread) })}
    actions={<ButtonLink size="sm" variant="primary" icon="message" href="#inbox-for-you">{t("inbox.open")}</ButtonLink>}>
    <ul className={styles.inboxFeed}>
      {fresh.map(i => <li key={`${i.thread}:${i.sequence}:${i.kind}`} className={styles.inboxItem} data-unread="yes">
        <span className={styles.inboxAvatar} aria-hidden="true" translate="no">{initial(name(i.from))}</span>
        <div className={styles.inboxBody}>
          <p className={styles.inboxHead}><strong translate="no">{name(i.from)}</strong> <Badge tone={i.kind === "task" ? "warn" : "accent"}>{t(KIND[i.kind])}</Badge>
            <span className={styles.inboxMeta}><span translate="no">{aboutText(i.target)}</span>{t("common.listSeparator")}<time dateTime={i.at}>{fmt.dateTime(i.at)}</time></span></p>
          <p className={styles.inboxText} translate="no">{i.text}</p>
        </div>
      </li>)}
    </ul>
  </Card>;
}

/** What the composer exposes to the page: the members panel's "Mention" writes "@Name " into the box. */
export type ComposerApi = { mention: (p: Person) => void };
/**
 * A message box where typing @ lists teammates; picking one writes "@Name" and mentions them. Only people still named in
 * the text when it is sent are mentioned. Arrow keys move through the list, Enter or Tab picks, Escape closes it.
 * `chat` (team chat, 11 Dec 2026): a one-line box pinned under the conversation, where Enter sends and Shift+Enter starts
 * a new line, with the label kept for screen readers and the teammate list opening upwards.
 */
export function MentionComposer({ people, me, label, submitLabel, busy, onSend, testId, rows = 3, chat = false, api }: { people: Person[]; me: string; label: string; submitLabel: string; busy: boolean; onSend: (text: string, mentions: string[]) => Promise<boolean>; testId: string; rows?: number; chat?: boolean; api?: { current: ComposerApi | null } }) {
  const [text, setText] = useState(""), [picked, setPicked] = useState<Map<string, string>>(new Map());
  const [query, setQuery] = useState<{ start: number; end: number; q: string } | null>(null), [active, setActive] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null), id = useId(), listId = id + "-people";
  const options = query ? people.filter(p => p.userId !== me && p.name.toLocaleLowerCase().includes(query.q.toLocaleLowerCase())).slice(0, 6) : [];
  const open = !!query && options.length > 0;
  const find = (value: string, caret: number) => {
    const m = /(?:^|\s)@([^\s@]{0,40})$/.exec(value.slice(0, caret));
    setQuery(m ? { start: caret - m[1].length - 1, end: caret, q: m[1] } : null); setActive(0);
  };
  const focusAt = (caret: number) => requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(caret, caret); });
  const choose = (p: Person) => {
    if (!query) return;
    const insert = "@" + p.name + " ", next = text.slice(0, query.start) + insert + text.slice(query.end), caret = query.start + insert.length;
    setText(next); setPicked(m => new Map(m).set(p.userId, p.name)); setQuery(null); focusAt(caret);
  };
  useEffect(() => {
    if (!api) return;
    api.current = { mention: p => {
      setText(v => { const next = (v && !/\s$/.test(v) ? v + " " : v) + "@" + p.name + " "; focusAt(next.length); return next; });
      setPicked(m => new Map(m).set(p.userId, p.name));
    } };
    return () => { api.current = null; };
  }, [api]);
  // The chat box grows with its text, up to a few lines, then scrolls.
  useEffect(() => { const b = box.current; if (!chat || !b) return; b.style.height = "auto"; b.style.height = Math.min(b.scrollHeight, 160) + "px"; }, [text, chat]);
  const submit = async () => {
    const value = text.trim(); if (!value || busy) return;
    const mentions = [...picked].filter(([, n]) => value.includes("@" + n)).map(([userId]) => userId);
    if (await onSend(value, mentions)) { setText(""); setPicked(new Map()); setQuery(null); }
  };
  const area = <textarea id={id} ref={box} value={text} rows={chat ? 1 : rows} maxLength={2000} required role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={listId}
    aria-activedescendant={open ? `${listId}-${active}` : undefined} aria-describedby={id + "-hint"} placeholder={chat ? t("inbox.chatPlaceholder") : undefined}
    onChange={e => { setText(e.target.value); find(e.target.value, e.target.selectionStart); }}
    onClick={e => find(e.currentTarget.value, e.currentTarget.selectionStart)}
    onBlur={() => setTimeout(() => setQuery(null), 150)}
    onKeyDown={e => {
      if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setActive(a => (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length); }
      else if (open && (e.key === "Enter" || e.key === "Tab")) { e.preventDefault(); choose(options[active]); }
      else if (open && e.key === "Escape") { e.preventDefault(); setQuery(null); }
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey || (chat && !e.shiftKey && !e.nativeEvent.isComposing))) { e.preventDefault(); void submit(); }
    }}/>;
  const list = open && <ul role="listbox" id={listId} className={chat ? `${styles.mentionList} ${styles.mentionUp}` : styles.mentionList} data-testid="mention-list" aria-label={t("inbox.mentionList")}>
    {options.map((p, i) => <li key={p.userId} id={`${listId}-${i}`} role="option" aria-selected={i === active} translate="no"
      onMouseDown={e => { e.preventDefault(); choose(p); }}>@{p.name}</li>)}
  </ul>;
  if (chat) return <form className={`${styles.composer} ${styles.chatComposer}`} data-testid={testId} onSubmit={e => { e.preventDefault(); void submit(); }}>
    <label htmlFor={id} className={styles.srOnly}>{label}</label>
    <div className={styles.composerBox}>{area}<Button variant="primary" type="submit" icon="message" disabled={busy || !text.trim()}>{submitLabel}</Button></div>
    {list}
    <p id={id + "-hint"} className={styles.composerHint}>{t("inbox.chatHow")}</p>
  </form>;
  return <form className={styles.composer} data-testid={testId} onSubmit={e => { e.preventDefault(); void submit(); }}>
    <label htmlFor={id}>{label}</label>
    {area}
    {list}
    <p id={id + "-hint"} className={styles.small}>{t("inbox.mentionHow")}</p>
    <div className={styles.row}><Button variant="primary" type="submit" icon="message" disabled={busy || !text.trim()}>{submitLabel}</Button></div>
  </form>;
}

// ---- Inbox › Team: the team chat (redesigned 11 Dec 2026, after a Slack-style reference) ----
// Messages run oldest to newest under day headings, with the box pinned underneath; each message shows the writer's photo
// (or initial), name, role and time on one line, with @mentions marked. A message can become a task for a teammate, with a
// due date, and be marked done; "Open tasks" lists only those. The side panel lists the members with their photos and roles,
// and lets this person upload their own photo, which every member sees (a `profile` body in the team conversation,
// lib/sharing/threads.ts). In the open Playground the same page shows a sample team, and nothing leaves the tab.
type TeamData = { joined: boolean; people: Person[]; mentionable: string[]; threads: Thread[]; profiles: Record<string, string | null> };
type Actions = {
  post: (text: string, mentions: string[]) => Promise<void>;
  reply: (id: string, text: string, mentions: string[]) => Promise<void>;
  task: (id: string, task: TaskState) => Promise<void>;
  photo: (photo: string | null) => Promise<void>;
};
const roleText = (role: string | null | undefined) => role && isRole(role) ? say(ROLE_LABEL[role]) : null;
const toneOf = (id: string) => String([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 6);
const dayKey = (iso: string) => new Date(iso).toDateString();
function dayLabel(iso: string) {
  const today = new Date(), yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  return dayKey(iso) === today.toDateString() ? t("inbox.today") : dayKey(iso) === yesterday.toDateString() ? t("inbox.yesterday") : fmt.date(iso);
}
const bySequence = (a: { sequence: string }, b: { sequence: string }) => BigInt(a.sequence) < BigInt(b.sequence) ? -1 : BigInt(a.sequence) > BigInt(b.sequence) ? 1 : 0;

/** A round picture: the member's photo when they have set one, otherwise their initial on a colour from their id. */
function Avatar({ id, name, photo, size = "md" }: { id: string; name: string; photo?: string | null; size?: "sm" | "md" | "lg" }) {
  // A small data URL from the encrypted team conversation (or the Playground sample), not a page asset.
  if (photo) return <img src={photo} alt="" className={styles.avatar} data-size={size} aria-hidden="true"/>;
  return <span className={styles.avatar} data-size={size} data-tone={toneOf(id)} aria-hidden="true" translate="no">{initial(name)}</span>;
}

/** Message text with every "@Name" of a member marked; a mention of this person stands out more. */
function Words({ text, people, me }: { text: string; people: Person[]; me: string }) {
  const names = people.map(p => p.name).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!names.length || !text.includes("@")) return <>{text}</>;
  const parts = text.split(new RegExp(`(@(?:${names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "g"));
  return <>{parts.map((part, i) => {
    const who = i % 2 === 1 ? people.find(p => "@" + p.name === part) : undefined;
    return who ? <mark key={i} className={styles.mention} data-me={who.userId === me ? "yes" : undefined}>{part}</mark> : part;
  })}</>;
}

/** Makes a picked image a 96 by 96 pixel JPEG small enough for one sealed message, cropped to the middle. */
async function shrink(file: File) {
  if (!file.type.startsWith("image/") || file.size > 20_000_000) throw new Error(msg("inbox.photoUnreadable"));
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error(msg("inbox.photoUnreadable")); }
  const size = 96, canvas = document.createElement("canvas"); canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext("2d"); if (!ctx) throw new Error(msg("inbox.photoUnreadable"));
  const side = Math.min(bitmap.width, bitmap.height);
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--surface").trim() || ctx.fillStyle;
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  for (const quality of [0.86, 0.76, 0.66, 0.56, 0.46, 0.36]) { const url = canvas.toDataURL("image/jpeg", quality); if (url.length <= PHOTO_MAX) return url; }
  throw new Error(msg("inbox.photoTooBig"));
}

/** Inbox › Team: the team chat. `demo`: the open Playground's sample team (no relay). */
export function TeamConversation({ client, userId, demo = false }: { client: VaultClient | null; userId: string; demo?: boolean }) {
  const [data, setData] = useState<TeamData | null>(() => demo ? { joined: true, mentionable: [], ...demoTeam(userId, t("inbox.you")) } : null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [note, setNote] = useState("");
  const [filter, setFilter] = useState<"all" | "tasks">("all"), [selected, setSelected] = useState<string | null>(null);
  const composer = useRef<ComposerApi | null>(null), scroller = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    if (demo || !client) return;
    try {
      const list = await client.call("threadList", { target: null });
      setData({ joined: list.joined, people: list.people, mentionable: list.readers.team ?? [], threads: list.threads.filter(x => x.target.type === "team"), profiles: list.profiles ?? {} });
      setError("");
    } catch (e) { setError(errorText(e)); }
  }, [client, demo]);
  useEffect(() => { void load(); const go = () => void load(); window.addEventListener(REFRESH, go); return () => window.removeEventListener(REFRESH, go); }, [load]);
  const posts = useMemo(() => [...(data?.threads ?? [])].sort((a, b) => bySequence(a.messages[0], b.messages[0])), [data]);
  const count = posts.length + posts.reduce((n, p) => n + p.messages.length, 0);
  // New messages scroll into view, as in any chat.
  useEffect(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; }, [count, filter]);

  // Demo: the sample team changes in this tab only. Live: each change is sealed and sent through the relay.
  const next = () => String(Math.max(0, ...(data?.threads ?? []).flatMap(x => x.messages.map(m => Number(m.sequence)))) + 1);
  const local = (change: (d: TeamData) => TeamData) => setData(d => d ? change(structuredClone(d)) : d);
  const actions: Actions = demo || !client ? {
    post: async (text, mentions) => { const at = new Date().toISOString(), sequence = next(), id = crypto.randomUUID();
      local(d => ({ ...d, threads: [...d.threads, { id, pack: "team", target: { type: "team", ref: ["team"], label: text.slice(0, 80) }, author: userId, createdAt: at, updatedAt: at, sequence, resolved: false, task: null,
        messages: [{ id: id + "-0", author: userId, text, at, mentions, sequence }], events: [{ id: id + "-0", author: userId, at, sequence, kind: "open" }] }] })); },
    reply: async (id, text, mentions) => { const at = new Date().toISOString(), sequence = next();
      local(d => { const x = d.threads.find(p => p.id === id); x?.messages.push({ id: id + "-" + sequence, author: userId, text, at, mentions, sequence }); return d; }); },
    task: async (id, task) => { local(d => { const x = d.threads.find(p => p.id === id); if (x) x.task = task; return d; }); },
    photo: async photo => { local(d => ({ ...d, profiles: { ...d.profiles, [userId]: photo } })); },
  } : {
    post: async (text, mentions) => { await client.call("relayThreadOpen", { target: { type: "team", ref: ["team"], label: text.replace(/\s+/g, " ").slice(0, 80) }, text, mentions, task: null }); },
    reply: async (id, text, mentions) => { await client.call("relayThreadReply", { id, text, mentions }); },
    task: async (id, task) => { await client.call("relayThreadTask", { id, task }); },
    photo: async photo => { await client.call("relayProfile", { photo }); },
  };
  async function run(work: () => Promise<void>, done: string) {
    setBusy(true); setError(""); setNote("");
    try { await work(); setNote(done); if (!demo) { await load(); threadsChanged(); } return true; }
    catch (e) { setError(errorText(e)); return false; }
    finally { setBusy(false); }
  }

  if (!data) return error ? <Notice tone="bad" role="alert">{say(error)}</Notice> : <p role="status">{t("relay.workingInTheEncrypted")}</p>;
  if (!data.joined) return <Notice tone="info" data-testid="team-not-joined">{t("thread.notJoined")}</Notice>;
  const members = data.people.filter(p => demo || data.mentionable.includes(p.userId) || p.userId === userId);
  const mentionable: Person[] = demo ? data.people : data.mentionable.map(id => data.people.find(p => p.userId === id) ?? { userId: id, name: id, role: null });
  const person = (id: string): Person => data.people.find(p => p.userId === id) ?? { userId: id, name: id, role: null };
  const photo = (id: string) => data.profiles[id] ?? null;
  const open = posts.filter(p => p.task && !p.task.done);
  const shown = filter === "tasks" ? open : posts;
  const me = person(userId), focus = selected ? person(selected) : null;
  // The Playground sends nothing, so it says so instead of "sent".
  const sent = demo ? msg("inbox.demoSent") : msg("thread.sent");
  const ctx = { userId, people: data.people, mentionable, person, photo, busy, actions, run, sent };

  return <div className={styles.chat} data-testid="team-conversation">
    <section className={styles.chatMain} aria-labelledby="team-chat-title">
      <header className={styles.chatHead}>
        <div>
          <h3 id="team-chat-title" className={styles.chatTitle}>{t("inbox.channel")}</h3>
          <p className={styles.chatSub}>{t("inbox.memberCount", { count: members.length })}</p>
        </div>
        <div className={styles.chatTools}>
          <span className={styles.avatarStack} aria-hidden="true">{members.slice(0, 5).map(m => <Avatar key={m.userId} id={m.userId} name={m.name} photo={photo(m.userId)} size="sm"/>)}</span>
          <div className={styles.chatFilter} role="group" aria-label={t("inbox.show")}>
            <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>{t("inbox.allMessages")}</button>
            <button type="button" aria-pressed={filter === "tasks"} data-testid="team-open-tasks" onClick={() => setFilter("tasks")}>{t("inbox.openTasks", { count: open.length })}</button>
          </div>
        </div>
      </header>
      <p className={styles.chatWarn} data-testid="team-everyone"><Icon name="shield" size={16}/><span>{t("inbox.teamEveryoneShort")}</span></p>
      {error && <Notice tone="bad" role="alert">{say(error)}</Notice>}
      <p role="status" aria-live="polite" className={styles.srOnly}>{busy ? t("relay.workingInTheEncrypted") : say(note)}</p>
      <div className={styles.chatScroll} ref={scroller} tabIndex={0} aria-label={t("inbox.messages")}>
        {!shown.length && <p className={styles.chatEmpty}>{t(filter === "tasks" ? "thread.tasksEmpty" : "inbox.teamEmpty")}</p>}
        <ol className={styles.chatList} aria-label={t("inbox.teamTitle")}>
          {shown.map((p, i) => {
            const first = p.messages[0], newDay = i === 0 || dayKey(shown[i - 1].messages[0].at) !== dayKey(first.at);
            return [newDay && <li key={"day-" + p.id} className={styles.dayDivider} aria-hidden="true"><span>{dayLabel(first.at)}</span></li>,
              <TeamPost key={p.id} post={p} {...ctx}/>];
          })}
        </ol>
      </div>
      <MentionComposer chat api={composer} people={mentionable} me={userId} label={t("inbox.newPost")} submitLabel={t("thread.send")} busy={busy} testId="team-new"
        onSend={(text, mentions) => run(() => actions.post(text, mentions), sent)}/>
    </section>
    <aside className={styles.chatSide} aria-label={t("inbox.members")}>
      <section className={styles.sideCard} data-testid="team-profile" aria-labelledby="team-me-heading">
        <h3 id="team-me-heading">{t("inbox.yourProfile")}</h3>
        <div className={styles.profile}>
          <Avatar id={userId} name={me.name} photo={photo(userId)} size="lg"/>
          <p className={styles.profileName} translate="no">{me.name}</p>
          {roleText(me.role) && <span className={styles.roleTag}>{roleText(me.role)}</span>}
          <div className={styles.profileActions}>
            <FilePick label={t(photo(userId) ? "inbox.changePhoto" : "inbox.addPhoto")} accept="image/png,image/jpeg,image/webp" disabled={busy} data-testid="team-photo"
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run(async () => actions.photo(await shrink(f)), msg("inbox.photoSaved")); }}/>
            {photo(userId) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => actions.photo(null), msg("inbox.photoRemoved"))}>{t("inbox.removePhoto")}</Button>}
          </div>
          <p className={styles.composerHint}>{t(demo ? "inbox.photoHintDemo" : "inbox.photoHint")}</p>
        </div>
      </section>
      {focus && <section className={styles.sideCard} data-testid="team-member-card" aria-labelledby="team-member-heading">
        <div className={styles.profile}>
          <Avatar id={focus.userId} name={focus.name} photo={photo(focus.userId)} size="lg"/>
          <h3 id="team-member-heading" className={styles.profileName} translate="no">{focus.name}</h3>
          {roleText(focus.role) && <span className={styles.roleTag}>{roleText(focus.role)}</span>}
          <div className={styles.profileActions}>
            {focus.userId !== userId && <Button size="sm" variant="primary" icon="message" onClick={() => composer.current?.mention(focus)}>{t("inbox.mention")}</Button>}
            <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>{t("thread.close")}</Button>
          </div>
        </div>
      </section>}
      <section className={styles.sideCard} aria-labelledby="team-members-heading">
        <h3 id="team-members-heading">{t("inbox.membersCount", { count: members.length })}</h3>
        <ul className={styles.memberList}>
          {members.map(m => <li key={m.userId}>
            <button type="button" className={styles.memberBtn} aria-pressed={selected === m.userId} onClick={() => setSelected(s => s === m.userId ? null : m.userId)}>
              <Avatar id={m.userId} name={m.name} photo={photo(m.userId)} size="sm"/>
              <span className={styles.memberText}><span className={styles.memberName} translate="no">{m.name}{m.userId === userId && m.name !== t("inbox.you") && <> {t("inbox.youTag")}</>}</span>
                {roleText(m.role) && <span className={styles.memberRole}>{roleText(m.role)}</span>}</span>
            </button>
          </li>)}
        </ul>
      </section>
    </aside>
  </div>;
}

type PostCtx = { userId: string; people: Person[]; mentionable: Person[]; person: (id: string) => Person; photo: (id: string) => string | null; busy: boolean; actions: Actions; run: (work: () => Promise<void>, done: string) => Promise<boolean>; sent: string };
function TeamPost({ post, userId, people, mentionable, person, photo, busy, actions, run, sent }: { post: Thread } & PostCtx) {
  const [replying, setReplying] = useState(false), [tasking, setTasking] = useState(false);
  const [assignee, setAssignee] = useState(post.task?.assignee ?? ""), [due, setDue] = useState(post.task?.due ?? "");
  const [first, ...replies] = post.messages, task = post.task;
  const line = (m: Thread["messages"][number], small = false) => {
    const who = person(m.author), role = roleText(who.role);
    return <div className={styles.msgRow}>
      <Avatar id={m.author} name={who.name} photo={photo(m.author)} size={small ? "sm" : "md"}/>
      <div className={styles.msgBody}>
        <p className={styles.msgHead}><strong className={styles.msgName} translate="no">{who.name}</strong>{role && <span className={styles.roleTag}>{role}</span>}
          <time className={styles.msgTime} dateTime={m.at} title={fmt.dateTime(m.at)}>{fmt.time(m.at)}</time>
          {m.mentions.includes(userId) && <Badge tone="accent">{t("relay.mentionsYou")}</Badge>}</p>
        <p className={styles.msgText} translate="no"><Words text={m.text} people={people} me={userId}/></p>
      </div>
    </div>;
  };
  const taskText = task && (task.done ? t("thread.taskDone") : task.assignee ? (task.due ? t("thread.taskFor", { name: person(task.assignee).name, date: fmt.date(task.due) }) : t("thread.taskForNoDue", { name: person(task.assignee).name })) : t("thread.task"));
  return <li className={styles.chatPost} data-testid="team-post" data-thread={post.id}>
    {line(first)}
    <div className={styles.msgIndent}>
      {task && <p className={styles.taskLine}><Badge tone={task.done ? "ok" : "warn"} icon={task.done ? "checkCircle" : "circle"} data-testid="team-task">{taskText}</Badge></p>}
      {replies.length > 0 && <ol className={styles.chatReplies} aria-label={t("inbox.replies", { count: replies.length })}>{replies.map(m => <li key={m.id}>{line(m, true)}</li>)}</ol>}
      {replying
        ? <MentionComposer people={mentionable} me={userId} label={t("thread.reply")} submitLabel={t("thread.send")} busy={busy} rows={2} testId="team-reply"
            onSend={async (text, mentions) => { const ok = await run(() => actions.reply(post.id, text, mentions), sent); if (ok) setReplying(false); return ok; }}/>
        : <div className={styles.msgActions}>
            <Button size="sm" variant="ghost" data-testid="team-reply-open" onClick={() => setReplying(true)}>{t("thread.reply")}</Button>
            <Button size="sm" variant="ghost" data-testid="team-task-open" onClick={() => setTasking(v => !v)}>{t(task ? "thread.editTask" : "thread.makeTask")}</Button>
            {task && <Button size="sm" variant="ghost" disabled={busy} data-testid="team-task-done" onClick={() => void run(() => actions.task(post.id, { ...task, done: !task.done }), msg("thread.taskSaved"))}>{t(task.done ? "inbox.reopenTask" : "thread.markDone")}</Button>}
          </div>}
      {tasking && <form className={styles.taskForm} data-testid="team-task-form" onSubmit={e => { e.preventDefault(); void run(() => actions.task(post.id, { assignee: assignee || null, due: due || null, done: task?.done ?? false }), msg("thread.taskSaved")).then(ok => { if (ok) setTasking(false); }); }}>
        <label>{t("thread.assignee")}<select value={assignee} onChange={e => setAssignee(e.target.value)}>
          <option value="">{t("thread.nobody")}</option>
          {mentionable.map(p => <option key={p.userId} value={p.userId} translate="no">{p.name}</option>)}
        </select></label>
        <label>{t("thread.due")}<input type="date" value={due} onChange={e => setDue(e.target.value)}/></label>
        <Button type="submit" variant="primary" size="sm" disabled={busy}>{t("thread.saveTask")}</Button>
        <Button size="sm" variant="ghost" onClick={() => setTasking(false)}>{t("inbox.cancel")}</Button>
      </form>}
    </div>
  </li>;
}
