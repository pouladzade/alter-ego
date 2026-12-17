import { sendProblem } from '../api/problems';
import { ProblemReporter } from './problemReporter';

/** The one reporter of this page. */
export const problems = new ProblemReporter(sendProblem, () => window.location.hash || '#/home');

/** Listens for everything nothing else caught. */
export function watchForProblems(): void {
  window.addEventListener('error', (event) => {
    problems.report(event.error ?? event.message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    problems.report(event.reason);
  });
}
