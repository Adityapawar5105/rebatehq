// The vault recovery code (sharing programme PR 2.3): 160 random bits as 40 characters, made and shown on this device only.
export const RECOVERY_CODE = /^[0-9A-F]{40}$/;
export const newRecoveryCode = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
export const normalizeCode = (text: string) => text.replace(/[\s-]/g, "").toUpperCase();
/** As it is shown and saved: eight groups of five. */
export const groupedCode = (code: string) => code.match(/.{5}/g)?.join("-") ?? "";
/** The person has the code in front of them: they typed its last four characters. */
export const confirmsCode = (code: string, typed: string) => RECOVERY_CODE.test(code) && normalizeCode(typed) === code.slice(-4);
