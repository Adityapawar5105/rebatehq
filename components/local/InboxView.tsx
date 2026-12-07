"use client";
// Inbox (8 Dec 2026, blueprint section 22, item 43): one section for working with the team instead of a card on Home.
// - For you: mentions, replies and tasks for this person (ThreadsInbox), with open tasks and the activity feed.
// - Team: a conversation about no record, where typing @ picks a teammate to mention. It is sealed under the workspace
//   key every member's device holds (lib/sharing/threads.ts, TEAM_PACK), so Sales Reps read it too: never post cost there.
// - Sharing: the device keys, approvals and shared references (RelayPanel), moved off Home.
// Notifications are the unread count on the sidebar link and a card on Home; both refresh when the worker reports a relay
// change (the doorbell, the minute poll or a send), and only while the app is open.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import type { Target, Thread } from "@/lib/sharing/threads";
import { fmt, msg, say, t, type MessageKey } from "@/lib/i18n";
import { Badge, Button, ButtonLink, Card, Notice } from "@/components/ui/ui";
import { REFRESH, aboutText, initial, threadsChanged } from "./Threads";
import styles from "./vault.module.css";

type List = Results["threadList"];
type Person = { userId: string; name: string };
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

/**
 * A message box where typing @ lists teammates; picking one writes "@Name" and mentions them. Only people still named in
 * the text when it is sent are mentioned. Arrow keys move through the list, Enter or Tab picks, Escape closes it.
 */
export function MentionComposer({ people, me, label, submitLabel, busy, onSend, testId, rows = 3 }: { people: Person[]; me: string; label: string; submitLabel: string; busy: boolean; onSend: (text: string, mentions: string[]) => Promise<boolean>; testId: string; rows?: number }) {
  const [text, setText] = useState(""), [picked, setPicked] = useState<Map<string, string>>(new Map());
  const [query, setQuery] = useState<{ start: number; end: number; q: string } | null>(null), [active, setActive] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null), id = useId(), listId = id + "-people";
  const options = query ? people.filter(p => p.userId !== me && p.name.toLocaleLowerCase().includes(query.q.toLocaleLowerCase())).slice(0, 6) : [];
  const open = !!query && options.length > 0;
  const find = (value: string, caret: number) => {
    const m = /(?:^|\s)@([^\s@]{0,40})$/.exec(value.slice(0, caret));
    setQuery(m ? { start: caret - m[1].length - 1, end: caret, q: m[1] } : null); setActive(0);
  };
  const choose = (p: Person) => {
    if (!query) return;
    const insert = "@" + p.name + " ", next = text.slice(0, query.start) + insert + text.slice(query.end), caret = query.start + insert.length;
    setText(next); setPicked(m => new Map(m).set(p.userId, p.name)); setQuery(null);
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(caret, caret); });
  };
  const submit = async () => {
    const value = text.trim(); if (!value || busy) return;
    const mentions = [...picked].filter(([, n]) => value.includes("@" + n)).map(([userId]) => userId);
    if (await onSend(value, mentions)) { setText(""); setPicked(new Map()); setQuery(null); }
  };
  return <form className={styles.composer} data-testid={testId} onSubmit={e => { e.preventDefault(); void submit(); }}>
    <label htmlFor={id}>{label}</label>
    <textarea id={id} ref={box} value={text} rows={rows} maxLength={2000} required role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={listId}
      aria-activedescendant={open ? `${listId}-${active}` : undefined} aria-describedby={id + "-hint"}
      onChange={e => { setText(e.target.value); find(e.target.value, e.target.selectionStart); }}
      onClick={e => find(e.currentTarget.value, e.currentTarget.selectionStart)}
      onBlur={() => setTimeout(() => setQuery(null), 150)}
      onKeyDown={e => {
        if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setActive(a => (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length); }
        else if (open && (e.key === "Enter" || e.key === "Tab")) { e.preventDefault(); choose(options[active]); }
        else if (open && e.key === "Escape") { e.preventDefault(); setQuery(null); }
        else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(); }
      }}/>
    {open && <ul role="listbox" id={listId} className={styles.mentionList} data-testid="mention-list" aria-label={t("inbox.mentionList")}>
      {options.map((p, i) => <li key={p.userId} id={`${listId}-${i}`} role="option" aria-selected={i === active} translate="no"
        onMouseDown={e => { e.preventDefault(); choose(p); }}>@{p.name}</li>)}
    </ul>}
    <p id={id + "-hint"} className={styles.small}>{t("inbox.mentionHow")}</p>
    <div className={styles.row}><Button variant="primary" type="submit" icon="message" disabled={busy || !text.trim()}>{submitLabel}</Button></div>
  </form>;
}

/** Inbox › Team: the team conversation, newest activity first, each post with its replies. */
export function TeamConversation({ client, userId }: { client: VaultClient; userId: string }) {
  const [list, setList] = useState<List | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [note, setNote] = useState("");
  const load = useCallback(async () => {
    try { setList(await client.call("threadList", { target: null })); setError(""); } catch (e) { setError(errorText(e)); }
  }, [client]);
  useEffect(() => { void load(); const go = () => void load(); window.addEventListener(REFRESH, go); return () => window.removeEventListener(REFRESH, go); }, [load]);
  async function send(action: "relayThreadOpen" | "relayThreadReply", data: never) {
    setBusy(true); setError(""); setNote("");
    try { await client.call(action, data); setNote(msg("thread.sent")); await load(); threadsChanged(); return true; }
    catch (e) { setError(errorText(e)); return false; }
    finally { setBusy(false); }
  }
  if (!list) return error ? <Notice tone="bad" role="alert">{say(error)}</Notice> : <p role="status">{t("relay.workingInTheEncrypted")}</p>;
  if (!list.joined) return <Notice tone="info" data-testid="team-not-joined">{t("thread.notJoined")}</Notice>;
  const people: Person[] = (list.readers.team ?? []).map(id => ({ userId: id, name: list.people.find(p => p.userId === id)?.name ?? id }));
  const name = (id: string) => list.people.find(p => p.userId === id)?.name ?? id;
  const posts = list.threads.filter(x => x.target.type === "team");
  return <div data-testid="team-conversation">
    <Notice tone="warn" data-testid="team-everyone">{t("inbox.teamEveryone")}</Notice>
    {error && <Notice tone="bad" role="alert">{say(error)}</Notice>}
    <p role="status" aria-live="polite" className={styles.small}>{busy ? t("relay.workingInTheEncrypted") : say(note)}</p>
    <MentionComposer people={people} me={userId} label={t("inbox.newPost")} submitLabel={t("thread.send")} busy={busy} testId="team-new"
      onSend={(text, mentions) => { const target: Target = { type: "team", ref: ["team"], label: text.replace(/\s+/g, " ").slice(0, 80) }; return send("relayThreadOpen", { target, text, mentions, task: null } as never); }}/>
    {!posts.length && <p className={styles.muted}>{t("inbox.teamEmpty")}</p>}
    <ol className={styles.teamPosts} aria-label={t("inbox.teamTitle")}>{posts.map(p => <TeamPost key={p.id} post={p} userId={userId} name={name} people={people} busy={busy} send={send}/>)}</ol>
  </div>;
}

function TeamPost({ post, userId, name, people, busy, send }: { post: Thread; userId: string; name: (id: string) => string; people: Person[]; busy: boolean; send: (action: "relayThreadReply", data: never) => Promise<boolean> }) {
  const [replying, setReplying] = useState(false);
  const [first, ...replies] = post.messages;
  const line = (m: Thread["messages"][number]) => <div className={styles.inboxItem}>
    <span className={styles.inboxAvatar} aria-hidden="true" translate="no">{initial(name(m.author))}</span>
    <div className={styles.inboxBody}>
      <p className={styles.inboxHead}><strong translate="no">{name(m.author)}</strong>{m.mentions.includes(userId) && <Badge tone="accent">{t("relay.mentionsYou")}</Badge>}
        <span className={styles.inboxMeta}><time dateTime={m.at}>{fmt.dateTime(m.at)}</time></span></p>
      <p className={styles.inboxText} translate="no">{m.text}</p>
    </div>
  </div>;
  return <li className={styles.teamPost} data-testid="team-post" data-thread={post.id}>
    {line(first)}
    {replies.length > 0 && <ol className={styles.teamReplies} aria-label={t("inbox.replies", { count: replies.length })}>{replies.map(m => <li key={m.id}>{line(m)}</li>)}</ol>}
    {replying
      ? <MentionComposer people={people} me={userId} label={t("thread.reply")} submitLabel={t("thread.send")} busy={busy} rows={2} testId="team-reply"
          onSend={async (text, mentions) => { const ok = await send("relayThreadReply", { id: post.id, text, mentions } as never); if (ok) setReplying(false); return ok; }}/>
      : <Button size="sm" variant="ghost" data-testid="team-reply-open" onClick={() => setReplying(true)}>{t("thread.reply")}</Button>}
  </li>;
}
