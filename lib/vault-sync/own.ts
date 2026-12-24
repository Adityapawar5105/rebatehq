// Sharing programme PR 4.3: which commands are the person's own changes to their vault. Only those start an upload of the cloud copy. What
// arrives from the team is saved in the vault as well, but every computer of the person gets it by itself: if it counted, two idle computers would
// take turns in saving a newer copy, and each would then be behind the other.
import { ACTIONS } from "../roles/access";
import type { Action } from "../vault/protocol";

/** Write commands that only take in what others sent or keep this computer's own connection to the team, each with the reason. */
export const NOT_OWN: Readonly<Partial<Record<Action, string>>> = {
  relayView: "reads and stores what the team sent", relaySync: "stores what the team sent", relayAuto: "joins and syncs by itself", relayRetry: "sends again", relayDiscard: "this computer's waiting list",
  relayRegister: "this computer's own sharing key", relayJoin: "this computer's own sharing key", quoteRelaySync: "a decision that arrived", quoteRelayInbox: "requests that arrived",
  cloudOpen: "opens the copy that is there; with a recovery code the service sends the vault itself",
  cloudTake: "takes the newer copy that is there", cloudKeep: "the service sends the vault itself",
  deviceWait: "this computer waits for approval",
  memberLeft: "the server removed someone already; the team's keys follow, also on a computer that is behind",
};
export const isOwnChange = (action: Action) => ACTIONS[action]?.mode === "write" && !(action in NOT_OWN);
