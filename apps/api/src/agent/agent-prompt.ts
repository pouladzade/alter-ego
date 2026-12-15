import type { AgentTask } from '@alter-ego/shared';

/** Name of the in-process tool the agent must call to finish a task. */
export const REPORT_TOOL = 'report_task_result';

const RULES = `Rules that always apply:
- Work only through the browser tools (mcp__playwright__*). The owner is already signed in to LinkedIn and Gmail in that browser. Never ask for or type a password.
- Pace yourself like a person: wait 5 to 15 seconds between page loads (use the wait tool). Never run several pages at once.
- Never guess. If a form asks something the owner's answers below do not cover (work permit, salary, language level, notice period, legal or personal facts), stop and report failure naming the exact question. A wrong answer on an application is worse than no application.
- If the site shows a warning, CAPTCHA, "unusual activity" notice or restriction, stop immediately and report failure with warning=true. Do not try to get around it.
- Finish every task by calling ${REPORT_TOOL} exactly once: ok=true with a short summary and any details, or ok=false with the reason. Do not end without calling it.
- The owner may send you messages while you work. Follow them; they override these steps but not the rules above.`;

/** Renders a payload value as plain text without risking "[object Object]". */
function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return value === undefined || value === null ? '' : JSON.stringify(value);
}

function answersBlock(answers: Record<string, unknown>): string {
  const lines = Object.entries(answers).map(([q, a]) => `- ${q} = ${text(a)}`);
  return lines.length > 0 ? lines.join('\n') : '- (none supplied)';
}

function section(task: AgentTask): string {
  const p = task.payload;
  switch (task.kind) {
    case 'linkedin_apply':
      return `Task: apply to this LinkedIn job with Easy Apply.
Job link: ${text(p['jobUrl'])}
${p['title'] ? `Title: ${text(p['title'])}\n` : ''}${p['company'] ? `Company: ${text(p['company'])}\n` : ''}
Answers the owner supplied (use only these for screening questions):
${answersBlock((p['answers'] ?? {}) as Record<string, unknown>)}

Steps: open the job, check it still accepts applications, start Easy Apply, fill each step with the saved resume and the answers above, review, submit. After submitting, open LinkedIn's Applied list (/my-items/saved-jobs/?cardType=APPLIED) and confirm the job appears there. Do not trust page text such as "Applied" alone. Report ok=true only when it appears in the Applied list.`;
    case 'linkedin_search':
      return `Task: search LinkedIn jobs. This is read only: do not apply to anything.
Keywords: ${text(p['keywords'])}
Location: ${text(p['location'])}
Easy Apply only: ${p['easyApplyOnly'] === true ? 'yes' : 'no'}

Return up to 10 matching jobs with title, company, location, link and whether it is Easy Apply, in the details of your report.`;
    case 'gmail_read':
      return `Task: read Gmail. This is read only: do not send, delete, archive or label anything.
Search query: ${text(p['query'])}
Maximum messages: ${text(p['maxResults'])}

Return sender, subject, date and a one or two line summary for each message in the details of your report.`;
    case 'gmail_send':
      return `Task: send this email from Gmail.
To: ${text(p['to'])}
Subject: ${text(p['subject'])}
Body:
${text(p['body'])}

Compose it exactly as written, send it, then open the Sent folder and confirm it is there. Report ok=true only after you see it in Sent.`;
  }
}

/** Builds the first message for a task session. */
export function buildTaskPrompt(task: AgentTask): string {
  return `You are the browser agent for a single owner. Task id: ${task.id}.\n\n${section(task)}\n\n${RULES}`;
}
