import assert from "node:assert/strict";
import { requestSolve } from "../src/lib/scheduling-transport.server.ts";

const savedFetch = globalThis.fetch;
const savedTimeout = AbortSignal.timeout;
let timeoutMs;
process.env.SCHEDULER_URL = "http://localhost:8090";
process.env.SCHEDULER_TOKEN = "test-scheduler-secret-32-characters";
try {
  AbortSignal.timeout = ms => { timeoutMs = ms; return savedTimeout(ms); };
  for (const [mode, seconds, deadline] of [["routine",180,270000],["operations",120,210000],[undefined,45,90000]]) {
    const plan = {planning_mode:mode,groups:[{id:"g",label:"Private display label",class_id:"c",band:"junior"}]};
    globalThis.fetch = async (url, options) => {
      assert.equal(url, "http://localhost:8090/solve");
      assert.equal(options.method, "POST");
      assert.equal(timeoutMs, deadline);
      assert.equal(options.headers.Authorization, "Bearer "+process.env.SCHEDULER_TOKEN);
      const payload = JSON.parse(options.body);
      assert.equal(payload.seconds, seconds);
      assert.equal(payload.snapshot.planning_mode, mode);
      assert.equal(payload.snapshot.groups[0].label, undefined);
      return new Response(JSON.stringify({status:"UNKNOWN",assignments:[],weekly_off:[]}));
    };
    assert.equal((await requestSolve(plan)).status, "UNKNOWN");
  }
  globalThis.fetch=async(_url,opts)=>{assert.equal(JSON.parse(opts.body).seconds,25);assert.equal(timeoutMs,115000);return new Response(JSON.stringify({status:"UNKNOWN",assignments:[],weekly_off:[]}));};
  await requestSolve({planning_mode:"operations",groups:[]},{strictProbe:true});
  globalThis.fetch=async()=>{throw new DOMException("timeout","TimeoutError");};
  await assert.rejects(()=>requestSolve({planning_mode:"operations",groups:[]}),/exceeded its time limit/);
  globalThis.fetch=async()=>{throw new TypeError("fetch failed");};
  await assert.rejects(()=>requestSolve({planning_mode:"operations",groups:[]}),/Could not connect/);
  console.log("Scheduler transport budgets and privacy checks passed.");
} finally {
  globalThis.fetch = savedFetch;
  AbortSignal.timeout = savedTimeout;
}
