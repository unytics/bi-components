---
budget: guide
---

# Evaluations and observability

Two ways to know whether a model writes the right dashboards. **Evaluations** measure a model and a prompt on a set of questions, before you ship. **Observability** logs what happens once people use them: the questions, the queries your engine refuses, how long the first figure takes. Then real questions become new cases.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/evals.svg"
</figure>

**Choose it when** a model writes dashboards for your users: before changing the model or the prompt, and to see which questions it gets wrong.

## 1. Run a set of questions

``` bash
npx bi-components eval evals/public --command "./ask-my-model.sh" --model my-model --out results/
```

For each question, the runner gives the model the system prompt of the set, validates its answer, renders it in a sandboxed frame whose queries DuckDB answers, and compares the queries it sends with those a right answer sends. A case is checked on its queries, never on its HTML: two dashboards that ask the engine the same thing are the same answer.

The table scores each model on whether its dashboards are valid, how many of the expected queries they send, whether they render with no error, and what they cost: [the figures](../reference/evals.md#evaluations). `evals/public` holds 60 questions in English and French, on the sample orders.

## 2. Plug your model

No provider is built in, and the library needs no key. The runner calls your model the way your application does: a shell command per case, or a function of yours. It can also score answers recorded earlier, with no model at all: keep the answers of a run, and a change of the prompt or of the validator is scored again for free. In CI, a baseline fails the run when a case that was valid is not anymore. The three ways to plug a model: [Plug your model](../reference/evals.md#plug-your-model); every option: [`bi-components eval`](../reference/cli.md#eval).

## 3. Log what happens

One callback receives every event: `onEvent` of `embedDashboard` and `createConversation` in JavaScript, `on_event` in Python. An event describes a question, a query (its names and counts), a refusal, the first figure, a runtime error. **An event never holds data**: no row, no value of a filter.

``` js
embedDashboard(element, { resolveQuery, onEvent: (event) => navigator.sendBeacon('/api/events', JSON.stringify(event)) });
```

What to log, and the events of each place: [Observability](../reference/evals.md#observability).

## 4. Turn questions into cases

A question whose dashboard worked (no refused query, no runtime error) becomes a case: its expected queries come from its `query` events. Before that, replace what names someone or something (people, stores, codes, amounts, e-mail addresses) with placeholders. The Streamlit example has a script that does both: [From a logged question to an evaluation case](../reference/evals.md#from-a-logged-question-to-an-evaluation-case).

## Go further

| To | See |
|---|---|
| Write a set of your own | [A set of cases](../reference/evals.md#a-set-of-cases) |
| The 60 public questions | [The public set](../reference/evals.md#the-public-set) |
| What the model is given | [The system prompt](../reference/generative-ai.md#the-system-prompt) |
