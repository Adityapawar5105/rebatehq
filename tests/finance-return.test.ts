import test from "node:test";
import assert from "node:assert/strict";
import { compareFinanceReturn } from "../lib/rebate/finance-return";

const original = 'record_type,reference,currency,paid,exported_at\r\nclaim,"A,1",USD,10.00,x\r\nclaim,002,USD,10.50,x';
const back = 'reference,currency,record_type,paid\n002,USD,claim,10.5\n"A,1",USD,claim,10';
test("finance return permits reordering and equivalent cents, and ignores only the export timestamp", () => {
  assert.deepEqual(compareFinanceReturn(original,back),{matched:2,missing:0,extra:0});
  for (const replacement of ["2,USD,claim,10.5","002,CAD,claim,10.5","002,USD,claim,10.51"]) {
    assert.deepEqual(compareFinanceReturn(original,back.replace("002,USD,claim,10.5",replacement)),{matched:1,missing:1,extra:1});
  }
});
test("finance return rejects malformed headers and counts repeated rows independently", () => {
  assert.equal(compareFinanceReturn(original,back.replace("reference","currency")),null);
  assert.equal(compareFinanceReturn(original,back+"\ntruncated"),null);
  assert.deepEqual(compareFinanceReturn(original,back+'\n"A,1",USD,claim,10'),{matched:2,missing:0,extra:1});
});
