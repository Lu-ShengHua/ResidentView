"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
process.env.RESIDENTVIEW_SKIP_LISTEN = "true";
const {validPatientId, schedulePageUrl} = require("../server");
const {createEmrContext} = require("../shared/emr-session");

test("patient identifiers accept M-style IDs and 5 to 12 digits", async () => {
  for (const id of ["81283", "350076", "123456789012", "M003876295"]) {
    assert.equal(validPatientId(id), true, id);
    assert.match(schedulePageUrl(id), new RegExp(`sick_id=${id}`, "i"));
    const context = await createEmrContext(id, {}, async () => "token");
    assert.equal(context.patientId, id.toUpperCase());
  }
});

test("patient identifiers still reject malformed or implausible values", () => {
  for (const id of ["", "1234", "1234567890123", "81283A", "../81283", "M"]) assert.equal(validPatientId(id), false, id);
});
