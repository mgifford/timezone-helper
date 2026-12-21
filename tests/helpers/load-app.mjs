import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import * as meetingScoring from "../../src/meeting-scoring.js";
import * as meetingTime from "../../src/meeting-time.js";
import * as meetingState from "../../src/meeting-state.js";
import * as timeZoneRules from "../../src/timezone-rules.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const APP_SOURCE = readFileSync(path.join(ROOT, "app.js"), "utf8").replace(
  /\ninit\(\);\s*$/,
  "\n",
);

/**
 * Load the classic app script without running init(). This lets baseline unit
 * tests exercise pure helpers while the roadmap moves them into modules.
 */
export function loadApp(hash = "") {
  const context = vm.createContext({
    Array,
    Boolean,
    Date,
    Error,
    Intl,
    JSON,
    Math,
    Number,
    Object,
    RegExp,
    String,
    console,
    document: {},
    fetch: async () => {
      throw new Error("fetch is not available in the unit-test harness");
    },
    setTimeout,
    clearTimeout,
    rulesModule: timeZoneRules,
    meetingScoringModule: meetingScoring,
    meetingTimeModule: meetingTime,
    meetingStateModule: meetingState,
    window: {
      addEventListener() {},
      location: { hash },
      localStorage: null,
    },
  });

  new vm.Script(APP_SOURCE, { filename: "app.js" }).runInContext(context);
  vm.runInContext("timeZoneRules = rulesModule;", context);
  vm.runInContext("meetingTime = meetingTimeModule;", context);
  vm.runInContext("meetingStateModule = meetingStateModule;", context);
  vm.runInContext("meetingScoring = meetingScoringModule;", context);

  return {
    context,
    evaluate(expression) {
      return vm.runInContext(expression, context);
    },
    evaluateJson(expression) {
      return JSON.parse(vm.runInContext(`JSON.stringify(${expression})`, context));
    },
  };
}
