// Shared with the quote UI. Keep the worker protocol and its schema compiler out of the page.
import { msg } from "../i18n/core";
import type { ShareInput } from "./protocol";

export class RelayError extends Error { constructor(public code:string,message:string){super(message);this.name='RelayError';} }
export function fail(message=msg("relay.proto.theSharedItemCould")):never {throw new RelayError('VERIFY',message);}
export function levelsFor(amountMinor:string,preset:ShareInput['preset']):1|2 {
 if(!/^(0|[1-9][0-9]{0,17})$/.test(amountMinor))fail();
 return preset==='conservative'||BigInt(amountMinor)>BigInt(500_000)?2:1;
}
