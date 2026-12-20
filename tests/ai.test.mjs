import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createAI } from "../server/ai.mjs";

async function setup(t, request, env = {}) {
  const handle = createAI(env, request);
  const server = createServer(handle);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  return (body, headers) => fetch(origin + "/api/ai", {
    method: "POST", headers: { origin, "content-type":"application/json", ...headers },
    body: JSON.stringify(body),
  });
}

const input = {mode:"generate",prompt:"Hello",context:"Empty",theme:"light"};
test("AI route rejects invalid requests before provider access", async t => {
  const send = await setup(t, assert.fail);
  assert.equal((await send(input,{origin:"https://example.com"})).status,403);
  assert.equal((await send(input,{"content-type":"text/plain"})).status,415);
  assert.equal((await send({...input,prompt:"x".repeat(33000)})).status,413);
  assert.equal((await send({...input,mode:"other"})).status,400);
  assert.equal((await send(input)).status,503);
});

test("AI proxy forwards the theme, redacts provider errors and limits requests", async t => {
  const calls = [];
  const send = await setup(t, async (url, options) => {
    calls.push({url,options});
    if (url.includes("cohere")) return new Response("private provider details", {status:400});
    return Response.json({candidates:[{content:{parts:[{text:"diagram"}]}}]});
  }, {GEMINI_API_KEY:"private",COHERE_API_KEY:"private"});
  assert.deepEqual(await (await send(input)).json(),{text:"diagram"});
  assert.match(calls[0].options.body,/light canvas/);
  assert.equal(calls[0].options.headers["x-goog-api-key"],"private");
  const error = await send({...input,mode:"chat"});
  assert.equal(error.status,502);
  assert.doesNotMatch(await error.text(),/private/);
  for (let i=2; i<10; i++) await send(input);
  assert.equal((await send(input)).status,429);
  assert.equal(calls.length,10);
});
