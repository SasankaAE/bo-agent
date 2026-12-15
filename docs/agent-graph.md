# Agent graph

Orchestration when `AGENT_ENGINE=langgraph`. The legacy supervisor stays the default until this path passes the eval suite. Business math, proposal rows, and `apply_create_budget` are unchanged. The graph only decides which of those to call, and where to pause.

Interrupts (`ask_user`, `confirm_intake`, `await_approval`) are their own nodes. A resume re-runs that node from the start, so those nodes do not write to the database. Intake saves, proposals, and budget apply happen in the following node and are idempotent.

Checkpoint thread ids are `tenantId:chatThreadId`, built on the server after a user-scoped ownership check. `tenantId`, `userId`, role, and the database client are passed in `config.configurable` on every request and are not stored in the checkpoint.

```mermaid
%%{init: {'flowchart': {'curve': 'linear'}}}%%
graph TD;
	__start__([<p>__start__</p>]):::first
	route(route)
	prepare(prepare)
	ask_user(ask_user)
	save_answers(save_answers)
	confirm_intake(confirm_intake)
	apply_confirm(apply_confirm)
	planner(planner)
	validate(validate)
	repair(repair)
	reviewer(reviewer)
	propose(propose)
	await_approval(await_approval)
	apply_decision(apply_decision)
	validate_edits(validate_edits)
	apply(apply)
	revise(revise)
	analyze(analyze)
	categorize(categorize)
	edit(edit)
	respond(respond)
	__end__([<p>__end__</p>]):::last
	__start__ --> route;
	analyze --> respond;
	apply --> respond;
	ask_user --> save_answers;
	await_approval --> apply_decision;
	categorize --> respond;
	confirm_intake --> apply_confirm;
	edit --> respond;
	repair --> planner;
	respond --> __end__;
	reviewer --> propose;
	route -.-> prepare;
	route -.-> ask_user;
	route -.-> save_answers;
	route -.-> confirm_intake;
	route -.-> apply_confirm;
	route -.-> planner;
	route -.-> validate;
	route -.-> repair;
	route -.-> reviewer;
	route -.-> propose;
	route -.-> await_approval;
	route -.-> apply_decision;
	route -.-> validate_edits;
	route -.-> apply;
	route -.-> revise;
	route -.-> analyze;
	route -.-> categorize;
	route -.-> edit;
	route -.-> respond;
	route -.-> __end__;
	prepare -.-> route;
	prepare -.-> ask_user;
	prepare -.-> save_answers;
	prepare -.-> confirm_intake;
	prepare -.-> apply_confirm;
	prepare -.-> planner;
	prepare -.-> validate;
	prepare -.-> repair;
	prepare -.-> reviewer;
	prepare -.-> propose;
	prepare -.-> await_approval;
	prepare -.-> apply_decision;
	prepare -.-> validate_edits;
	prepare -.-> apply;
	prepare -.-> revise;
	prepare -.-> analyze;
	prepare -.-> categorize;
	prepare -.-> edit;
	prepare -.-> respond;
	prepare -.-> __end__;
	save_answers -.-> route;
	save_answers -.-> prepare;
	save_answers -.-> ask_user;
	save_answers -.-> confirm_intake;
	save_answers -.-> apply_confirm;
	save_answers -.-> planner;
	save_answers -.-> validate;
	save_answers -.-> repair;
	save_answers -.-> reviewer;
	save_answers -.-> propose;
	save_answers -.-> await_approval;
	save_answers -.-> apply_decision;
	save_answers -.-> validate_edits;
	save_answers -.-> apply;
	save_answers -.-> revise;
	save_answers -.-> analyze;
	save_answers -.-> categorize;
	save_answers -.-> edit;
	save_answers -.-> respond;
	save_answers -.-> __end__;
	apply_confirm -.-> route;
	apply_confirm -.-> prepare;
	apply_confirm -.-> ask_user;
	apply_confirm -.-> save_answers;
	apply_confirm -.-> confirm_intake;
	apply_confirm -.-> planner;
	apply_confirm -.-> validate;
	apply_confirm -.-> repair;
	apply_confirm -.-> reviewer;
	apply_confirm -.-> propose;
	apply_confirm -.-> await_approval;
	apply_confirm -.-> apply_decision;
	apply_confirm -.-> validate_edits;
	apply_confirm -.-> apply;
	apply_confirm -.-> revise;
	apply_confirm -.-> analyze;
	apply_confirm -.-> categorize;
	apply_confirm -.-> edit;
	apply_confirm -.-> respond;
	apply_confirm -.-> __end__;
	planner -.-> route;
	planner -.-> prepare;
	planner -.-> ask_user;
	planner -.-> save_answers;
	planner -.-> confirm_intake;
	planner -.-> apply_confirm;
	planner -.-> validate;
	planner -.-> repair;
	planner -.-> reviewer;
	planner -.-> propose;
	planner -.-> await_approval;
	planner -.-> apply_decision;
	planner -.-> validate_edits;
	planner -.-> apply;
	planner -.-> revise;
	planner -.-> analyze;
	planner -.-> categorize;
	planner -.-> edit;
	planner -.-> respond;
	planner -.-> __end__;
	validate -.-> route;
	validate -.-> prepare;
	validate -.-> ask_user;
	validate -.-> save_answers;
	validate -.-> confirm_intake;
	validate -.-> apply_confirm;
	validate -.-> planner;
	validate -.-> repair;
	validate -.-> reviewer;
	validate -.-> propose;
	validate -.-> await_approval;
	validate -.-> apply_decision;
	validate -.-> validate_edits;
	validate -.-> apply;
	validate -.-> revise;
	validate -.-> analyze;
	validate -.-> categorize;
	validate -.-> edit;
	validate -.-> respond;
	validate -.-> __end__;
	propose -.-> route;
	propose -.-> prepare;
	propose -.-> ask_user;
	propose -.-> save_answers;
	propose -.-> confirm_intake;
	propose -.-> apply_confirm;
	propose -.-> planner;
	propose -.-> validate;
	propose -.-> repair;
	propose -.-> reviewer;
	propose -.-> await_approval;
	propose -.-> apply_decision;
	propose -.-> validate_edits;
	propose -.-> apply;
	propose -.-> revise;
	propose -.-> analyze;
	propose -.-> categorize;
	propose -.-> edit;
	propose -.-> respond;
	propose -.-> __end__;
	apply_decision -.-> route;
	apply_decision -.-> prepare;
	apply_decision -.-> ask_user;
	apply_decision -.-> save_answers;
	apply_decision -.-> confirm_intake;
	apply_decision -.-> apply_confirm;
	apply_decision -.-> planner;
	apply_decision -.-> validate;
	apply_decision -.-> repair;
	apply_decision -.-> reviewer;
	apply_decision -.-> propose;
	apply_decision -.-> await_approval;
	apply_decision -.-> validate_edits;
	apply_decision -.-> apply;
	apply_decision -.-> revise;
	apply_decision -.-> analyze;
	apply_decision -.-> categorize;
	apply_decision -.-> edit;
	apply_decision -.-> respond;
	apply_decision -.-> __end__;
	validate_edits -.-> route;
	validate_edits -.-> prepare;
	validate_edits -.-> ask_user;
	validate_edits -.-> save_answers;
	validate_edits -.-> confirm_intake;
	validate_edits -.-> apply_confirm;
	validate_edits -.-> planner;
	validate_edits -.-> validate;
	validate_edits -.-> repair;
	validate_edits -.-> reviewer;
	validate_edits -.-> propose;
	validate_edits -.-> await_approval;
	validate_edits -.-> apply_decision;
	validate_edits -.-> apply;
	validate_edits -.-> revise;
	validate_edits -.-> analyze;
	validate_edits -.-> categorize;
	validate_edits -.-> edit;
	validate_edits -.-> respond;
	validate_edits -.-> __end__;
	revise -.-> route;
	revise -.-> prepare;
	revise -.-> ask_user;
	revise -.-> save_answers;
	revise -.-> confirm_intake;
	revise -.-> apply_confirm;
	revise -.-> planner;
	revise -.-> validate;
	revise -.-> repair;
	revise -.-> reviewer;
	revise -.-> propose;
	revise -.-> await_approval;
	revise -.-> apply_decision;
	revise -.-> validate_edits;
	revise -.-> apply;
	revise -.-> analyze;
	revise -.-> categorize;
	revise -.-> edit;
	revise -.-> respond;
	revise -.-> __end__;
	classDef default fill:#f2f0ff,line-height:1.2;
	classDef first fill-opacity:0;
	classDef last fill:#bfb6fc;

```

## Nodes

| Node | What it does |
| --- | --- |
| route | Keyword classification. Injection-shaped text is out of scope. Viewers cannot build, edit, or categorize. |
| prepare | Loads the saved intake when the checkpoint has none, then picks the next question, confirmation, or planning. |
| ask_user | `interrupt({ type: "ask_user" })` only. |
| save_answers | Validates the form with Zod and merges it through the existing intake save. Amounts come from the form. |
| confirm_intake | `interrupt({ type: "confirm_intake" })` only. |
| apply_confirm | Drafting stays blocked until the person confirms. |
| planner | `buildBudgetPlan` / `runPlanner`. The model does not compute totals. |
| validate | `validateBudgetPlan`. This is the authority. |
| repair | Sends the validator errors back. Stops after 2 repairs. |
| reviewer | Advisory `runReviewer`. A failing review does not block a valid plan. |
| propose | Inserts one pending `create_budget` row, keyed by thread id and plan hash. |
| await_approval | `interrupt({ type: "approve_plan" })` only. |
| apply_decision | Checks the resume schema and the caller's role. |
| validate_edits | Re-validates line edits before apply. |
| apply | Calls the idempotent `apply_create_budget` callback. |
| revise | Records the previous proposal as superseded and plans again, at most 3 times. |
| analyze / categorize / edit | Read-only or explanatory. They do not write a budget. |
| respond | Plain-language reply through the output guard. |
