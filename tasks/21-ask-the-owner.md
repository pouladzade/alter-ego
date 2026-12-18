# 21. Questions only the owner answers

Owner, 2026-12-18: "if someone asks if dealing with a human and AI, then [it] shows it to me and I write
to the model and alter ego just answer my exact text", and "add a 5 second timer for that button if no
answer then model can reply that he is an AI".

## Why

Job forms and messages often ask whether the applicant is a person or a program, or whether AI was
used. The clone never answers such a question itself. Until now the browser agent stopped and
reported the task as failed, so every such form ended the application.

## What it does

1. The browser agent meets a question only the owner may answer (above all: is this a person or a
   program, was AI used). It calls the tool `ask_master` with the exact words of the question and
   stops. The page stays open; the task stays `running`.
2. The task carries `question { id, text, askedAt, until }`. The web app reads the tasks again as soon
   as the asking event arrives, not at the next poll. The question shows:
   - on Home, right above the message box, with the task's name, the question as plain text
     (it comes from a website), a text box and two buttons: **Send exactly this** and
     **Don't answer**;
   - in Needs you and on the task wherever `TaskAttention` appears;
   - in the core's state ("Asks you: Someone asks a question only you answer.") before the state of the run.
3. **Send exactly this**: `POST /api/agent/tasks/:id/question/answer { answer }`. The answer is sent to
   the running session with the instruction to give exactly these words, nothing added, changed or
   left out; where the form has choices, to pick the one that says the same. The task goes on.
4. **Don't answer**: `POST /api/agent/tasks/:id/question/decline`. The agent leaves the question and the
   form as they are, sends nothing and reports the task as not done.
5. No answer within 5 seconds (owner, 2026-12-18): the clone answers truthfully by itself that it is an AI
   working for its Master, naming no model, company or software, and the task goes on. The 5 seconds count
   from when the card is on the owner's screen (`POST …/question/hold { typing: false }`, once). As soon as
   the owner types, the clock stops: the clone waits up to 3 minutes (`{ typing: true }`). Added after the
   owner's test: the card appeared late and was gone before an answer could be typed.
6. The turn that asked ends without a reminder to finish; the answer starts the next turn. Stop ends the wait.
7. The owner's answer is never changed by the app: it is not filtered or rewritten, only trimmed at the ends.
8. Audit: `agent_task.question_asked`, `agent_task.question_answered` (with the answer),
   `agent_task.question_declined`. Timeline: one status line each.

## In the chat

When the owner asks the chat clone to answer an email that asks this question, the clone asks the owner
in one sentence what to answer. With the owner's words it calls `send_owner_words { to, subject }`: the
app takes the owner's message of that turn as the whole body (`ownerWords`), so the model never writes or
changes it. "The truth" makes the clone write that it is an AI working for its Master. Added after the
owner's first test, where the chat clone wrote the answer itself.

The email carries `askFirst: true` and waits for the owner's button (`held.kind = 'ask'`) even where the
email limit lets mail go alone; a second `send_owner_words` to the same person while one waits is refused,
so an approval message ("I approved it") can never become a body. The browser agent, when a rule asks for
approval that the task lacks, reports that it waits for the button and never asks for a yes in the chat.
Added after the owner's second test (18:41), where the written rule "never send before approval" made the
browser agent refuse three times and "I approved it" was queued as a body.

## Limits

- One question at a time; a second `ask_master` while one waits is refused ("Wait for the answer").
- The question is at most 2000 characters, the answer at most 4000.
- A question exists only while the session runs; a restart ends the task as it ends today.
- The AI never chooses the answer. Without the owner's text nothing is answered.

## Out of scope

Questions from the chat (only the owner talks there); CAPTCHAs (the agent reports them as today).
