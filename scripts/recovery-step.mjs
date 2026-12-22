// Sharing programme PR 2.3: a vault is made only after its recovery code was kept. The gates do what a person does: they read the code and
// type its last four characters back. Returns the code, for the tests that use it later. Test vaults only: nothing is printed.
export async function keepRecoveryCode(page) {
  const code = (await page.getByTestId("recovery-secret").innerText()).trim();
  if (!/^([0-9A-F]{5}-){7}[0-9A-F]{5}$/.test(code)) throw new Error("The set-up screen shows no recovery code");
  await page.getByTestId("recovery-confirm").fill(code.slice(-4)); return code;
}
