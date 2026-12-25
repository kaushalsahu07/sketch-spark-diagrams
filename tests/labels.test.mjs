import {test} from "node:test";
import assert from "node:assert/strict";
import {simplifyLabels} from "../src/features/assistant/lib/labels.ts";

test("familiar labels and multi-word phrases require no provider",async()=>{
  const review=await simplifyLabels(["Application Programming Interface Gateway","User registration",
    "Approved?","Start","API","No","Database","Send OTP","End"],assert.fail);
  assert.equal(review.unknown,0);
  assert.deepEqual([...review.changes],[["Application Programming Interface Gateway","API Gateway"],
    ["User registration","Sign up"],["Database","DB"]]);
});

test("only distinct unknown labels are requested once and reused",async()=>{
  const calls=[];
  const review=await simplifyLabels(["User interface","Quarterly reconciliation","Quarterly reconciliation","Vendor onboarding"],async labels=>{
    calls.push(labels);
    return ["Quarterly review","Add vendor"];
  });
  assert.deepEqual(calls,[["Quarterly reconciliation","Vendor onboarding"]]);
  assert.equal(review.changes.get("User interface"),"UI");
  const again=await simplifyLabels(["Vendor onboarding"],assert.fail);
  assert.equal(again.unknown,0);
  assert.equal(again.changes.get("Vendor onboarding"),"Add vendor");
});

test("invalid AI results preserve local changes and leave unknown words alone",async()=>{
  const review=await simplifyLabels(["Administrator","Unfamiliar phrase","two\nlines"],async()=>[]);
  assert.ok(review.warning);
  assert.equal(review.skipped,1);
  assert.deepEqual([...review.changes],[["Administrator","Admin"]]);
});
