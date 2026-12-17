import type { AgentEvent } from '@alter-ego/shared';
import { RichText } from './RichText';

function timeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/**
 * One agent event timeline row. Shared by the Live panel and the task detail
 * drawer so both places render events identically.
 */
export function EventRow({ event }: { event: AgentEvent }) {
  const time = timeLabel(event.at);
  switch (event.type) {
    case 'owner':
      return (
        <div className="ag-lv-row lv-owner">
          <div className="ag-lv-bubble">
            <p className="ag-lv-text">{event.text}</p>
            <p className="ag-lv-time">{time}</p>
          </div>
        </div>
      );
    case 'assistant':
      return (
        <div className="ag-lv-row lv-assistant">
          <div className="ag-lv-bubble">
            <RichText text={event.text} />
            <p className="ag-lv-time">{time}</p>
          </div>
        </div>
      );
    case 'tool':
      return (
        <div className="ag-lv-row lv-tool">
          <details className="ag-lv-detail">
            <summary>
              <span className="ag-lv-toolname">{event.text}</span>
              <span className="ag-lv-time">{time}</span>
            </summary>
            {event.data !== null && (
              <pre className="ag-lv-pre">{JSON.stringify(event.data, null, 2)}</pre>
            )}
          </details>
        </div>
      );
    case 'tool_result':
      return (
        <div className="ag-lv-row lv-result">
          <details className="ag-lv-detail">
            <summary>
              <span className="ag-lv-resulttext">{event.text}</span>
              <span className="ag-lv-time">{time}</span>
            </summary>
            {event.data !== null && (
              <pre className="ag-lv-pre">{JSON.stringify(event.data, null, 2)}</pre>
            )}
          </details>
        </div>
      );
    case 'status':
      return (
        <div className="ag-lv-row lv-status">
          <span className="ag-lv-statusline">{event.text}</span>
        </div>
      );
    case 'error':
      return (
        <div className="ag-lv-row lv-error" role="alert">
          <p className="ag-lv-errtext">{event.text}</p>
          <p className="ag-lv-time">{time}</p>
        </div>
      );
    default:
      return null;
  }
}
