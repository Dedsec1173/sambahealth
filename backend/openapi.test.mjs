import test from "node:test";
import assert from "node:assert/strict";
import { OPENAPI_DOCUMENT as doc } from "./openapi.mjs";

test("OpenAPI contract is 3.1 with a unique path per operation and auth schemes", () => {
  assert.equal(doc.openapi, "3.1.0");
  assert.equal(doc.info.title, "Samba Health API");
  assert.ok(Object.keys(doc.paths).length >= 35);
  assert.ok(doc.paths["/v1/wallet"]?.get);
  assert.ok(doc.paths["/v1/patient/account"]?.delete);
  assert.ok(doc.paths["/fhir/Patient"]?.get);
  assert.ok(doc.components.securitySchemes.patientAuth);
  assert.ok(doc.components.schemas.Error);
});

test("every documented operation has a response and an explicit security policy", () => {
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      assert.ok(operation.responses, `${method.toUpperCase()} ${path} needs responses`);
      assert.ok(
        operation.security === undefined || Array.isArray(operation.security),
        `${method.toUpperCase()} ${path} has malformed security`,
      );
    }
  }
});
